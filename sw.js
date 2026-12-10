/* Orfeu offline: guarda a página e os dados no aparelho; os dados se renovam quando há sinal. */
// Mudou algum arquivo da página? Suba a versão, senão o aparelho continua com o guardado.
const VERSAO = "orfeu-20";
const PAGINA = [
  "./", "index.html", "app.js", "orfeu.js", "aovivo.js", "estilo.css", "manifest.webmanifest", "icone.svg",
  "fontes/archivo.woff2", "fontes/jetbrains-mono.woff2",
];

self.addEventListener("install", (e) => {
  // `cache: "reload"`: busca na rede, não no cache HTTP do navegador; sem isso a versão nova podia
  // guardar o app.js antigo (o GitHub Pages deixa os arquivos 10 minutos no cache do navegador).
  const pedidos = [...PAGINA, "dados.json"].map((u) => new Request(u, { cache: "reload" }));
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(pedidos)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.endsWith("dados.json")) {
    // Dados: tenta a rede (versão nova) e cai no guardado sem sinal.
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          const copia = r.clone();
          caches.open(VERSAO).then((c) => c.put(e.request, copia));
          return r;
        })
        .catch(() => caches.match(e.request))
    );
    return;
  }
  // Página: do aparelho primeiro (abre na hora, sem sinal).
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
