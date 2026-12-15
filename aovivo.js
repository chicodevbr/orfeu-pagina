/*
 * Orfeu: consulta ao vivo ao Discogs, com sinal, para o disco que não está na base offline.
 *
 * O token do Discogs fica só no aparelho (colado em "Ajustes"); a página chama a API direto (o
 * Discogs aceita chamadas do navegador). Três consultas por disco: a busca, a ficha (faixas,
 * nota) e o preço (anúncio mais barato em reais). O disco vira o mesmo formato do catálogo
 * (`dados.json`), então as razões e o veredito são os mesmos do offline.
 *
 * Funciona no navegador (window.OrfeuAoVivo) e no Node (require), para os testes.
 */
(function (raiz) {
  "use strict";

  var API = "https://api.discogs.com";

  // "Roberto Carlos (2)" e "Erasmo Carlos*" → os nomes de verdade (como `nome_limpo` no Python).
  function nomeLimpo(nome) {
    return String(nome || "").replace(/\s*\(\d+\)$/, "").replace(/\*+$/, "").trim();
  }

  // "Dennis Yost" + "And" + "The Classics IV" (como `creditos` no Python).
  function creditos(artistas) {
    var texto = "";
    (artistas || []).forEach(function (a) {
      var juncao = String(a.join || "").trim();
      texto += nomeLimpo(a.name) + (juncao === "," ? ", " : " " + juncao + " ");
    });
    return texto.split(/\s+/).filter(Boolean).join(" ");
  }

  // "Caetano Veloso & A Outra Banda Da Terra" é do Caetano: o artista principal, se o mapa o
  // conhece (as mesmas junções de `artista_principal` no Python).
  var JUNCOES = [" & ", " e ", " and ", " com ", " y ", ", ", " / ", " + ", " feat", " with "];
  function principal(artista, conhecido, chave) {
    if (!conhecido || conhecido(chave(artista, true))) return artista;
    var minusculo = artista.toLowerCase();
    var corte = -1;
    JUNCOES.forEach(function (j) {
      var i = minusculo.indexOf(j);
      if (i > 0 && (corte < 0 || i < corte)) corte = i;
    });
    var antes = corte > 0 ? artista.slice(0, corte) : "";
    return antes && conhecido(chave(antes, true)) ? antes : artista;
  }

  // Um resultado da busca ("Artista - Título") para a lista de escolha.
  function doBusca(r) {
    var titulo = String(r.title || "");
    var i = titulo.indexOf(" - ");
    var comunidade = r.community || {};
    return {
      discogs: r.id,
      a: i >= 0 ? nomeLimpo(titulo.slice(0, i)) : "",
      t: i >= 0 ? titulo.slice(i + 3) : titulo,
      ano: parseInt(r.year, 10) || 0,
      pais: r.country || "",
      selo: nomeLimpo((r.label || [])[0] || ""),
      catno: r.catno || "",
      formato: (r.format || []).join(", "),
      tem: comunidade.have || 0,
      quer: comunidade.want || 0,
    };
  }

  // Edição brasileira primeiro (é a que está no sebo), depois a mais comum.
  function ordenar(lista) {
    return lista.slice().sort(function (x, y) {
      var bx = x.pais === "Brazil" ? 0 : 1, by = y.pais === "Brazil" ? 0 : 1;
      return bx - by || y.tem - x.tem;
    });
  }

  // Ficha + preço → disco no formato do catálogo. `conhecido(ka)`: o artista está no mapa.
  function disco(ficha, preco, hoje, chave, conhecido) {
    var comunidade = ficha.community || {};
    var nota = comunidade.rating || {};
    var artista = creditos(ficha.artists);
    var titulo = String(ficha.title || "");
    var selo = (ficha.labels || [])[0] || {};
    var menor = (preco && preco.lowest_price) || {};
    var faixas = (ficha.tracklist || [])
      .filter(function (f) { return (f.type_ || "track") === "track"; })
      .map(function (f) { return f.title; });
    var d = {
      a: artista,
      t: titulo,
      ka: chave(principal(artista, conhecido, chave), true),
      kt: chave(titulo),
      ano: ficha.year || 0,
      pais: ficha.country || "",
      selo: nomeLimpo(selo.name || ""),
      catno: selo.catno || "",
      tem: comunidade.have || 0,
      quer: comunidade.want || 0,
      discogs: ficha.id,
      origem: "ao vivo",
      fx: faixas,
    };
    if (menor.value && (menor.currency || "BRL") === "BRL") {
      d.ref = Math.round(menor.value * 100) / 100;
      d.nv = (preco && preco.num_for_sale) || 0;
      d.ref_data = hoje;
    }
    if (nota.count) {
      d.nota = nota.average;
      d.vt = nota.count;
    }
    var formatos = [];
    (ficha.formats || []).forEach(function (f) { formatos = formatos.concat(f.descriptions || []); });
    if (formatos.indexOf("Unofficial Release") >= 0) d.nao_oficial = true;
    return d;
  }

  // Erros em português, sem o token.
  function erro(status) {
    if (status === 401 || status === 403) return "o Discogs recusou o token (confira em Ajustes)";
    if (status === 404) return "o Discogs não achou este disco";
    if (status === 429) return "muitas consultas seguidas: espere um minuto";
    return "o Discogs não respondeu (" + status + ")";
  }

  function Cliente(token, buscar) {
    this.token = token;
    this.buscar = buscar || (typeof fetch !== "undefined" ? fetch.bind(raiz) : null);
  }

  Cliente.prototype.json = function (caminho, params) {
    var url = API + caminho;
    var qs = Object.keys(params || {})
      .map(function (k) { return k + "=" + encodeURIComponent(params[k]); })
      .join("&");
    if (qs) url += "?" + qs;
    return this.buscar(url, { headers: { Authorization: "Discogs token=" + this.token } })
      .catch(function () { throw new Error("sem sinal: a consulta ao vivo precisa de internet"); })
      .then(function (r) {
        if (!r.ok) throw new Error(erro(r.status));
        return r.json();
      });
  };

  // Busca por texto livre, só vinil; até `quantos` edições, as brasileiras primeiro.
  Cliente.prototype.procurar = function (texto, quantos) {
    return this.json("/database/search", {
      q: texto, type: "release", format: "Vinyl", per_page: quantos || 25,
    }).then(function (d) { return ordenar((d.results || []).map(doBusca)); });
  };

  Cliente.prototype.disco = function (id, hoje, chave, conhecido) {
    var self = this;
    return Promise.all([
      self.json("/releases/" + id),
      // Sem preço (nenhum anúncio, falha): o disco vem do mesmo jeito, sem referência.
      self.json("/marketplace/stats/" + id, { curr_abbr: "BRL" }).catch(function () { return null; }),
    ]).then(function (r) { return disco(r[0], r[1], hoje, chave, conhecido); });
  };

  // Lacrado: o código de barras (só dígitos) ou o nº de catálogo do plástico → as edições em vinil
  // que o Discogs tem com ele (até 100). Cada uma diz se é "Unofficial Release" (pirata).
  function codigoLimpo(codigo) {
    var c = String(codigo || "").trim();
    var digitos = c.replace(/[\s-]/g, "");
    // EAN-8, UPC (12), EAN-13 e 14 dígitos; "066 791835 1" (10) é número de catálogo.
    return /^(\d{8}|\d{12,14})$/.test(digitos) ? { barcode: digitos } : { catno: c };
  }
  Cliente.prototype.conferir = function (codigo) {
    var self = this;
    var buscar = function (params) {
      params.type = "release";
      params.format = "Vinyl";
      params.per_page = 100;
      return self.json("/database/search", params).then(function (d) {
        return (d.results || []).map(function (r) {
          var x = doBusca(r);
          x.pirata = (r.format || []).indexOf("Unofficial Release") >= 0;
          return x;
        });
      });
    };
    var params = codigoLimpo(codigo);
    // Código de barras que o Discogs não conhece: tenta como número de catálogo.
    return buscar(params).then(function (lista) {
      return lista.length || !params.barcode ? lista : buscar({ catno: String(codigo).trim() });
    });
  };
  // As edições → o aviso. "oficial": só oficiais; "pirata": só não oficiais; "misto": as duas
  // (lacrado e novo com número antigo costuma ser a pirata); "nada": o Discogs não conhece.
  // Edições iguais (selo, ano, país) viram um grupo, com quantas versões tem.
  var RECENTE = 2005;
  function grupos(lista) {
    var por = {}, ordem = [];
    lista.forEach(function (x) {
      var k = [x.selo, x.ano, x.pais].join("|");
      if (!por[k]) { por[k] = { selo: x.selo, ano: x.ano, pais: x.pais, catno: x.catno, a: x.a, t: x.t,
        discogs: x.discogs, tem: 0, versoes: 0 }; ordem.push(por[k]); }
      por[k].versoes += 1;
      por[k].tem += x.tem || 0;
      if ((x.tem || 0) > (por[k].maior || -1)) { por[k].maior = x.tem || 0; por[k].discogs = x.discogs; }
    });
    return ordem.sort(function (a, b) { return b.tem - a.tem; });
  }
  function lacrado(lista) {
    var piratas = lista.filter(function (x) { return x.pirata; });
    var oficiais = lista.filter(function (x) { return !x.pirata; });
    var tipo = !lista.length ? "nada" : !piratas.length ? "oficial" : !oficiais.length ? "pirata" : "misto";
    var recentes = oficiais.filter(function (x) { return x.ano >= RECENTE; });
    return {
      tipo: tipo,
      oficiais: grupos(oficiais),
      piratas: grupos(piratas),
      // Misto sem oficial recente: lacrado e novo, com esse número, é quase certamente pirata.
      lacradoSuspeito: tipo === "pirata" || (tipo === "misto" && !recentes.length),
    };
  }

  // Importar: as edições oficiais em vinil do mesmo álbum (o master do Discogs), as mais comuns
  // e as brasileiras, cada uma com o menor anúncio em reais. `quantas` de fora, até 3 brasileiras.
  function versao(v) {
    var formato = String(v.format || "");
    var comunidade = (v.stats && v.stats.community) || {};
    return {
      discogs: v.id,
      selo: nomeLimpo(v.label || ""),
      catno: String(v.catno || "").split(",")[0].trim(),
      pais: v.country || "",
      ano: parseInt(v.released, 10) || 0,
      formato: formato,
      tem: comunidade.in_collection || 0,
      pirata: formato.indexOf("Unofficial Release") >= 0,
    };
  }
  function escolherEdicoes(versoes, quantas) {
    var oficiais = versoes.filter(function (v) { return !v.pirata; })
      .sort(function (a, b) { return b.tem - a.tem; });
    var br = oficiais.filter(function (v) { return v.pais === "Brazil"; }).slice(0, 3);
    var fora = oficiais.filter(function (v) { return v.pais !== "Brazil"; }).slice(0, quantas || 6);
    return br.concat(fora);
  }
  Cliente.prototype.edicoes = function (releaseId, quantas) {
    var self = this;
    return self.json("/releases/" + releaseId).then(function (ficha) {
      if (!ficha.master_id) return { titulo: ficha.title, edicoes: [] };
      var pagina = function (n) {
        return self.json("/masters/" + ficha.master_id + "/versions",
          { format: "Vinyl", per_page: 100, page: n });
      };
      return pagina(1).then(function (d) {
        var pags = (d.pagination && d.pagination.pages) || 1;
        return (pags > 1 ? pagina(2).catch(function () { return { versions: [] }; })
          : Promise.resolve({ versions: [] }))
          .then(function (d2) { return (d.versions || []).concat(d2.versions || []); });
      }).then(function (versoes) {
        var escolhidas = escolherEdicoes(versoes.map(versao), quantas);
        return Promise.all(escolhidas.map(function (e) {
          return self.json("/marketplace/stats/" + e.discogs, { curr_abbr: "BRL" })
            .catch(function () { return null; })
            .then(function (p) {
              var menor = (p && p.lowest_price) || {};
              if (menor.value && (menor.currency || "BRL") === "BRL") {
                e.ref = Math.round(menor.value * 100) / 100;
                e.nv = p.num_for_sale || 0;
              }
              return e;
            });
        })).then(function (edicoes) {
          return { titulo: ficha.title, artista: creditos(ficha.artists), edicoes: edicoes };
        });
      });
    });
  };

  var api = {
    versao: versao,
    escolherEdicoes: escolherEdicoes,
    codigoLimpo: codigoLimpo,
    lacrado: lacrado,
    nomeLimpo: nomeLimpo,
    creditos: creditos,
    principal: principal,
    doBusca: doBusca,
    ordenar: ordenar,
    disco: disco,
    Cliente: Cliente,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.OrfeuAoVivo = api;
})(this);
