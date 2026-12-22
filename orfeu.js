/*
 * Orfeu: razões, travas e veredito, no aparelho (sem rede).
 *
 * Espelho de src/orfeu/razoes.py e src/orfeu/veredito.py. Os mesmos casos
 * (tests/casos_veredito.yaml) rodam nos dois lados; mudou a regra lá, muda aqui.
 * Funciona no navegador (window.Orfeu) e no Node (require), para os testes.
 */
(function (raiz) {
  "use strict";

  var GOSTO = ["eu amo", "vizinho do meu gosto", "reconhecido", "faixas fortes"];
  var LISTA = "lista"; // nivel das razões das listas de gosto (cinema, brega…)
  var SEM_ARTISTA = ["various", "varios", "diversos", "unknown artist"];

  // Forma de comparação: sem acento, minúscula, & = and, sem pontuação; artista sem "the" na frente.
  function chave(nome, artista) {
    var texto = String(nome || "")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^\p{L}\p{N}_]+/gu, " ")
      .trim();
    if (artista && texto.indexOf("the ") === 0) texto = texto.slice(4);
    return texto;
  }

  function arred(x) {
    return Math.round((x + Number.EPSILON) * 100) / 100;
  }

  function milhar(n) {
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function reais(v) {
    var partes = arred(v).toFixed(2).split(".");
    return "R$ " + milhar(Number(partes[0])) + "," + partes[1];
  }

  function Base(dados) {
    this.artistas = dados.artistas || {};
    this.albuns = dados.albuns || {};
    this.listas = dados.listas || [];
    this.curadas = dados.curadas || [];
    this.colecao = new Set(dados.colecao || []);
    this.colecaoEdicoes = dados.colecao_edicoes || {};
    // Cópia boa à venda por edição do Discogs: {id: [preço, data, "visto"|"fora"|"loja"]}.
    this.precosBons = dados.precos_bons || {};
    // Disco novo à venda no Brasil, por álbum (ka|kt): o oficial [preço, data, loja]; o pirata, o
    // selo e a loja (só aviso).
    this.precosNovos = dados.precos_novos || {};
    this.novosPiratas = dados.novos_piratas || {};
  }
  Base.prototype.artista = function (nome, k) {
    return this.artistas[k !== undefined ? k : chave(nome, true)] || null;
  };
  Base.prototype.album = function (ka, kt) {
    return this.albuns[ka + "|" + kt] || null;
  };
  Base.prototype.tenho = function (ka, kt) {
    return this.colecao.has(ka + "|" + kt);
  };
  // Tenho este disco? {tenho: true, anos} | {homonimo: "1983"} | {}. Com a edição do Discogs
  // (o disco do catálogo), separa homônimos: os vários "Kleiton & Kledir" do mesmo artista.
  // Sem a edição (disco digitado), o nome basta, e os anos das minhas cópias vão junto.
  Base.prototype.posse = function (ka, kt, discogs, prensagens) {
    if (!this.tenho(ka, kt)) return {};
    var eds = this.colecaoEdicoes[ka + "|" + kt] || [];
    var anos = eds.map(function (e) { return e.ano; }).filter(Boolean).join(", ");
    if (!discogs) return { tenho: true, anos: anos };
    var minhas = [discogs].concat(prensagens || []);
    var mesma = eds.some(function (e) { return !e.id || minhas.indexOf(e.id) >= 0; });
    if (mesma || !eds.length) return { tenho: true, anos: anos };
    return { homonimo: anos || "outra edição" };
  };
  // "caetano cinema transcendental" → Caetano Veloso + "cinema transcendental": o maior começo
  // do texto que é (ou começa) o nome de um artista do mapa; entre vários, o que eu mais ouço.
  Base.prototype.separarArtista = function (digitado) {
    var palavras = String(digitado || "").trim().split(/\s+/).filter(Boolean);
    var artistas = this.artistas;
    var chaves = Object.keys(artistas);
    for (var n = palavras.length; n >= 1; n--) {
      var k = chave(palavras.slice(0, n).join(" "), true);
      if (!k) continue;
      var melhor = null;
      chaves.forEach(function (c) {
        if (c !== k && c.indexOf(k + " ") !== 0) return;
        var a = artistas[c];
        // Primeiro quem eu ouço, depois o nome exato, depois o mais ouvido.
        var nota = [a.m > 0 ? 1 : 0, c === k ? 1 : 0, a.m];
        if (!melhor || nota[0] > melhor.nota[0] || (nota[0] === melhor.nota[0] &&
            (nota[1] > melhor.nota[1] || (nota[1] === melhor.nota[1] && nota[2] > melhor.nota[2])))) {
          melhor = { a: a, nota: nota };
        }
      });
      if (melhor && (melhor.nota[0] || melhor.nota[1])) {
        return { artista: melhor.a.n, titulo: palavras.slice(n).join(" ") };
      }
    }
    return { artista: "", titulo: String(digitado || "").trim() };
  };

  // [razão, item] das listas de gosto: artista pelo artista; compositor pelo artista ou pelo
  // título; diretor e filme pelo título.
  Base.prototype.itensDoDisco = function (artista, titulo) {
    var noTitulo = " " + chave(titulo) + " ";
    var noArtista = " " + chave(artista) + " ";
    var achados = [];
    this.listas.forEach(function (lista) {
      lista.itens.forEach(function (item) {
        var porTitulo = item.tipo !== "artista" && item.tipo !== "compositor";
        var onde = item.tipo === "artista" ? noArtista : item.tipo === "compositor" ? noTitulo + noArtista : noTitulo;
        var bate = item.termos.some(function (t) {
          // Diretor e filme não valem quando o próprio artista tem o nome (a banda Fellini).
          if (porTitulo && noArtista.indexOf(" " + t + " ") >= 0) return false;
          return onde.indexOf(" " + t + " ") >= 0;
        });
        if (bate) achados.push([lista.razao, item]);
      });
    });
    return achados;
  };

  // [lista, item] das listas curadas (os 100 maiores da Rolling Stone…): título igual (ou um
  // apelido), um dos artistas no crédito por palavras inteiras (ou "Various"); com `obrig`, o
  // título principal só com o ano do disco (o "Tim Maia" de 1970 ou o de 1971). Igual a
  // `curadas_do_disco` no Python.
  Base.prototype.curadasDoDisco = function (artista, titulo, anos) {
    var kt = chave(titulo);
    var ka = chave(artista);
    var noArtista = " " + ka + " ";
    var achados = [];
    this.curadas.forEach(function (lista) {
      lista.discos.forEach(function (item) {
        var i = item.kt.indexOf(kt);
        if (i < 0) return;
        if (SEM_ARTISTA.indexOf(ka) < 0 && !item.ka.some(function (a) { return noArtista.indexOf(" " + a + " ") >= 0; })) return;
        if (i === 0 && item.obrig && anos.indexOf(item.ano) < 0) return; // só o título principal pede o ano
        achados.push([lista, item]);
      });
    });
    return achados;
  };

  // Chaves do disco: as calculadas no Python (catálogo) ou as daqui (disco digitado).
  function chaves(disco) {
    return {
      ka: disco.ka !== undefined ? disco.ka : chave(disco.artista, true),
      kt: disco.kt !== undefined ? disco.kt : chave(disco.titulo),
    };
  }

  // O menor anúncio, entre muitas cópias, barato demais para ser de um disco bom (Poor, sem capa).
  function pisoSuspeito(ref, nv, config) {
    var corte = config.piso_suspeito;
    if (!corte || !ref) return false;
    return Number(nv || 0) >= corte.copias && ref < corte.abaixo_de;
  }

  function textoPisoSuspeito(ref, nv) {
    return "menor anúncio no Discogs " + reais(ref) + " entre " + nv +
      " à venda: provavelmente cópia Poor ou sem capa, não serve de preço";
  }

  function custoEmCasa(referencia, config) {
    return arred(referencia + Number(config.frete.brasil));
  }

  // Cópia boa no Brasil estimada pelo menor anúncio do Discogs: k × piso^b (config.preco_estimado).
  function precoEstimado(piso, config) {
    var regra = config.preco_estimado;
    if (!regra) return piso;
    return arred(Number(regra.k) * Math.pow(piso, Number(regra.b)));
  }

  var FONTES_BOM = {
    visto: "vista à venda", loja: "VG+ em loja brasileira do Discogs", fora: "vista à venda fora do Brasil",
  };

  // A referência do teto (espelho de `mercado` em razoes.py): a cópia boa vista ou de loja BR;
  // senão, a estimada pelo menor anúncio, que não vale quando é piso suspeito.
  function mercado(disco, config) {
    var frete = reais(Number(config.frete.brasil));
    if (disco.bom) {
      var fonte = FONTES_BOM[disco.bom_fonte] || FONTES_BOM.visto;
      var data = disco.bom_data ? ", " + disco.bom_data : "";
      if (disco.bom_fonte === "fora") {
        // Já é o custo chegando em casa: envio e impostos estimados por mim.
        return {
          valor: disco.bom, em_casa: disco.bom, estimado: false,
          texto: "cópia boa importada ~" + reais(disco.bom) + " já com envio e impostos (" + fonte + data + ")",
        };
      }
      return {
        valor: disco.bom, em_casa: custoEmCasa(disco.bom, config), estimado: false,
        texto: "cópia boa no Brasil " + reais(disco.bom) + " (" + fonte +
          (disco.bom_data ? ", " + disco.bom_data : "") + ") + frete ~" + frete,
      };
    }
    if (!disco.ref || pisoSuspeito(disco.ref, disco.nv, config)) return null;
    var valor = precoEstimado(disco.ref, config);
    return {
      valor: valor, em_casa: custoEmCasa(valor, config), estimado: true,
      texto: "cópia boa no Brasil estimada em ~" + reais(valor) + " pelo menor anúncio do Discogs, " +
        reais(disco.ref) + (disco.ref_data ? " (" + disco.ref_data + ")" : "") + ", + frete ~" + frete,
    };
  }

  function provavelExterior(referencia, config) {
    var centavos = Math.round(referencia * 100) % 100;
    return config.frete.centavos_brasil.indexOf(centavos) < 0;
  }

  // `frete`: o frete de fora em reais (padrão: o da config), para a conta da importação.
  function custoDoExterior(referencia, config, frete) {
    var f = config.frete;
    var envio = frete == null ? f.exterior : Number(frete);
    var base = ((referencia + envio) * (1 + f.imposto_exterior)) / (1 - f.icms);
    return arred(base + f.taxa_correios);
  }

  // A conta linha a linha (disco, frete, imposto, ICMS por dentro, Correios → em casa).
  function contaDoExterior(referencia, config, frete) {
    var f = config.frete;
    var envio = frete == null ? Number(f.exterior) : Number(frete);
    var comImposto = (referencia + envio) * (1 + f.imposto_exterior);
    var comIcms = comImposto / (1 - f.icms);
    return {
      disco: arred(referencia),
      frete: arred(envio),
      imposto: arred(comImposto - referencia - envio),
      icms: arred(comIcms - comImposto),
      correios: arred(Number(f.taxa_correios)),
      total: custoDoExterior(referencia, config, envio),
    };
  }

  function regravacao(disco, base) {
    var itens = base.itensDoDisco(disco.artista, disco.titulo);
    var noArtista = " " + chave(disco.artista) + " ";
    for (var i = 0; i < itens.length; i++) {
      var item = itens[i][1];
      if (item.tipo === "filme" && item.compositor && noArtista.indexOf(" " + item.kcompositor + " ") < 0) {
        return (
          "possível regravação: a trilha original de " + item.nome + " é de " + item.compositor +
          ", não de " + disco.artista
        );
      }
    }
    return "";
  }

  function limiteAposta(disco, base, config) {
    var regra = config.aposta;
    var a = base.artista(disco.artista, chaves(disco).ka) || {};
    if ((a.o || 0) >= regra.ouvintes_reconhecido) return Number(regra.maximo_reconhecido);
    var p = Number(a.p || 0);
    if (base.itensDoDisco(disco.artista, disco.titulo).length) p = 1.0; // lista de gosto
    return arred(regra.minimo + (regra.maximo_menor - regra.minimo) * p);
  }

  function razao(nome, forca, texto, fonte, nivel) {
    return { nome: nome, forca: forca, texto: texto, fonte: fonte, nivel: nivel || "" };
  }

  function calcular(disco, base, config) {
    var r = [];
    var k = chaves(disco);
    var semArtista = SEM_ARTISTA.indexOf(chave(disco.artista)) >= 0;
    var a = semArtista ? {} : base.artista(disco.artista, k.ka) || {};
    var album = base.album(k.ka, k.kt);
    var regra = config.eu_amo;

    if (album && (album.pos <= regra.album_top || album.loved)) {
      r.push(razao("eu amo", "forte",
        "álbum nº " + album.pos + " da minha vida, " + milhar(album.exec) + " execuções", "Last.fm", "A"));
    } else if (!semArtista && (a.m || 0) >= regra.artista_execucoes) {
      r.push(razao("eu amo", "forte", "ouvi " + milhar(a.m) + " vezes " + a.n, "Last.fm", "B"));
    } else if (!semArtista && (a.m || 0) > 0) {
      r.push(razao("eu amo", "fraca", "ouvi " + a.m + " vezes " + a.n, "Last.fm", "C"));
    }

    regra = config.vizinho;
    var prox = semArtista ? 0 : Number(a.p || 0);
    if (prox >= regra.fraca) {
      var viz = (a.v || []).slice(0, 3).join(", ");
      r.push(razao("vizinho do meu gosto", prox >= regra.forte ? "forte" : "fraca",
        "proximidade " + prox.toFixed(2) + (viz ? ", perto de " + viz : ""),
        "ListenBrainz e MusicBrainz (mapa de artistas)"));
    }

    regra = config.reconhecido;
    var ouvintes = semArtista ? 0 : a.o || 0;
    var tem = disco.tem || 0;
    var partes = [];
    if (ouvintes >= regra.ouvintes_fraca) partes.push(milhar(ouvintes) + " ouvintes no ListenBrainz");
    if (tem >= regra.tem_fraca) partes.push(milhar(tem) + " pessoas têm no Discogs");
    var curadas = base.curadasDoDisco(disco.artista, disco.titulo,
      [disco.ano, disco.ano_edicao, disco.ano_obra].filter(Boolean));
    curadas.forEach(function (par) {
      partes.push("nº " + par[1].pos + " entre " + par[0].nome + " (" + par[0].curta + ")");
    });
    if (partes.length) {
      var forte = curadas.length > 0 || ouvintes >= regra.ouvintes_forte || tem >= regra.tem_forte;
      r.push(razao("reconhecido", forte ? "forte" : "fraca", partes.join("; "),
        "ListenBrainz e Discogs" + (curadas.length ? ", listas curadas (dados/curadas)" : "")));
    }

    if (disco.rff) {
      var texto = disco.ff + " faixas fortes";
      if (disco.dest && disco.dest.length) texto += ": " + disco.dest.slice(0, 3).join("; ");
      r.push(razao("faixas fortes", "forte", texto, "Discogs, ListenBrainz e Last.fm"));
    }

    var porLista = {};
    var ordem = [];
    base.itensDoDisco(disco.artista, disco.titulo).forEach(function (par) {
      if (!porLista[par[0]]) { porLista[par[0]] = []; ordem.push(par[0]); }
      porLista[par[0]].push(par[1]);
    });
    ordem.forEach(function (nome) {
      r.push(razao(nome, "forte",
        porLista[nome].map(function (c) { return c.nome + " (" + c.tipo + ")"; }).join(", "),
        "dados/listas", LISTA));
    });

    var aposta = limiteAposta(disco, base, config);
    if (disco.preco <= aposta) {
      r.push(razao("aposta barata", "fraca", reais(disco.preco) + " ≤ aposta de " + reais(aposta), "config.yaml"));
    }
    var m = mercado(disco, config);
    if (m && disco.preco <= m.em_casa * config.abaixo_do_mercado) {
      r.push(razao("abaixo do mercado", "forte",
        reais(disco.preco) + " contra " + reais(m.em_casa) + " em casa (" + m.texto + ")",
        m.estimado ? "estimativa pelo Discogs (config.yaml)" : "preço de cópia boa no Brasil"));
    }
    return r;
  }

  function deGosto(r) {
    return GOSTO.indexOf(r.nome) >= 0 || r.nivel === LISTA;
  }

  function fatorRazoes(razoes, config) {
    var f = config.teto.razoes;
    var melhor = 1.0;
    razoes.forEach(function (r) {
      if (!deGosto(r) || r.forca !== "forte") return;
      if (r.nome === "eu amo") melhor = Math.max(melhor, f["eu_amo_" + r.nivel] || f.outra_forte);
      else if (r.nivel === LISTA) melhor = Math.max(melhor, f.lista || f.outra_forte);
      else melhor = Math.max(melhor, f.outra_forte);
    });
    return melhor;
  }

  function calcularTeto(disco, razoes, config) {
    var m = mercado(disco, config);
    if (!m) return null;
    var regra = config.teto;
    var estado = regra.estado[disco.estado || regra.estado_padrao] || 1.0;
    var teto = m.em_casa * estado * fatorRazoes(razoes, config);
    if (regra.maximo) teto = Math.min(teto, Number(regra.maximo));
    if (config.orcamento_mes) teto = Math.min(teto, Number(config.orcamento_mes));
    return arred(teto);
  }

  function precoComDesconto(etiqueta, config, pix) {
    var desconto = pix === false ? 0 : Number(config.desconto_pix || 0);
    return arred(etiqueta * (1 - desconto));
  }

  /*
   * disco: {artista, titulo, preco, estado, ref, ref_data, tem, quer, ff, rff, dest, nao_oficial,
   *         promo, ano_edicao, ano_obra, ja_tenho, homonimo, discogs, pr, ka, kt}
   */
  function avaliar(disco, base, config) {
    var bom = disco.discogs && !disco.bom ? base.precosBons[disco.discogs] : null;
    if (bom) disco = Object.assign({}, disco, { bom: bom[0], bom_data: bom[1], bom_fonte: bom[2] });
    if (disco.novo === undefined && disco.novo_pirata === undefined) {
      var kn = chaves(disco);
      var novo = base.precosNovos[kn.ka + "|" + kn.kt];
      var pirata = base.novosPiratas[kn.ka + "|" + kn.kt];
      if (novo) disco = Object.assign({}, disco, { novo: novo[0], novo_data: novo[1], novo_loja: novo[2] });
      if (pirata) disco = Object.assign({}, disco, { novo_pirata: pirata });
    }
    var piso = disco.ref;
    var suspeito = pisoSuspeito(piso, disco.nv, config);
    if (suspeito) disco = Object.assign({}, disco, { ref: null, ref_data: "" });
    var razoes = calcular(disco, base, config);
    var aposta = limiteAposta(disco, base, config);
    if (config.orcamento_mes) aposta = Math.min(aposta, Number(config.orcamento_mes));
    // O novo oficial chegando em casa é o limite: usada mais cara que ele não compensa.
    var novoEmCasa = disco.novo ? custoEmCasa(disco.novo, config) : null;
    if (novoEmCasa !== null) aposta = Math.min(aposta, novoEmCasa);
    var gosto = razoes.filter(deGosto);
    var forte = gosto.some(function (r) { return r.forca === "forte"; });
    var teto = forte ? calcularTeto(disco, razoes, config) : gosto.length ? aposta : null;
    if (novoEmCasa !== null && teto !== null) teto = Math.min(teto, novoEmCasa);
    var tetoPeloNovo = teto !== null && teto === novoEmCasa;
    var avisos = [];
    var emCasa = null;
    if (disco.ano_edicao && disco.ano_obra && disco.ano_edicao - disco.ano_obra >= 10) {
      avisos.push("reedição de " + disco.ano_edicao + " (obra de " + disco.ano_obra + ")");
    }
    var m = mercado(disco, config);
    if (suspeito && piso) avisos.push(textoPisoSuspeito(piso, disco.nv));
    if (m) {
      emCasa = m.em_casa;
      avisos.push("em casa: ~" + reais(emCasa) + " (" + m.texto + ")");
    } else if (!suspeito) {
      avisos.push("sem preço de referência no Discogs");
    }
    if (disco.novo && novoEmCasa !== null) {
      avisos.push("novo oficial: " + reais(disco.novo) + " (" + (disco.novo_loja || "loja") +
        (disco.novo_data ? ", " + disco.novo_data : "") + "), ~" + reais(novoEmCasa) + " em casa");
    }
    if (disco.novo_pirata) {
      avisos.push("a edição nova à venda (" + disco.novo_pirata + ") é pirata: não serve de preço");
    }
    if (m && m.estimado && disco.ref && provavelExterior(disco.ref, config)) {
      avisos.push("o menor anúncio parece de fora (centavos quebrados): trazer de lá sairia ~" +
        reais(custoDoExterior(disco.ref, config)) + ", e no Brasil pode custar mais que a referência");
    }
    if (disco.promo) avisos.push("cópia promocional: pode valer mais que a referência do Discogs");
    var alerta = regravacao(disco, base);
    if (alerta) avisos.push(alerta);

    function v(nome, motivo) {
      return { nome: nome, motivo: motivo, razoes: razoes, avisos: avisos, teto: teto, aposta: aposta, em_casa: emCasa };
    }
    var k = chaves(disco);
    var posse = disco.ja_tenho ? { tenho: true } : base.posse(k.ka, k.kt, disco.discogs, disco.pr);
    if (posse.tenho) {
      return v("Já tenho", "já está na coleção" +
        (posse.anos && !disco.discogs ? " (a minha é de " + posse.anos + "; se esta for outra edição, confira)" : ""));
    }
    var homonimo = disco.homonimo || posse.homonimo;
    if (homonimo) return v("Confira", "tenho outro disco com este nome (" + homonimo + "): confira se é o mesmo");
    if (config.teto.estado_ruim.indexOf(disco.estado) >= 0) return v("Passa", "estado " + disco.estado);
    if (!gosto.length) return v("Passa", "nenhuma razão de gosto");
    if (disco.nao_oficial) return v("Confira", "lançamento não oficial no Discogs");
    if (alerta) return v("Confira", alerta);
    var limite = teto !== null ? teto : aposta;
    if (forte && teto !== null && disco.preco <= teto) {
      return v("Pega", reais(disco.preco) + " ≤ teto de " + reais(teto));
    }
    var fracao = config.teto.oportunidade;
    // Só com preço de cópia boa visto: a estimativa (±40%) não justifica passar do teto.
    var emCasaRef = novoEmCasa !== null ? Math.min(emCasa, novoEmCasa) : emCasa;
    if (forte && m && !m.estimado && fracao && disco.preco <= emCasaRef * fracao) {
      return v("Pega", "oportunidade única: " + reais(disco.preco) + " contra ~" + reais(emCasaRef) +
        " em casa (acima do teto de " + reais(teto) + ", mas menos da metade do mercado)");
    }
    if (disco.preco <= aposta) return v("Aposta", reais(disco.preco) + " ≤ aposta de " + reais(aposta));
    if (disco.promo || teto === null) {
      return v("Confira", (disco.promo ? "promo" : "sem referência") + ": " + reais(disco.preco) +
        " passa de " + reais(limite));
    }
    if (tetoPeloNovo) {
      return v("Tá caro", reais(disco.preco) + " passa de ~" + reais(teto) + ", o novo oficial em casa (" +
        (disco.novo_loja || "loja") + "): melhor comprar novo");
    }
    return v("Tá caro", reais(disco.preco) + " passa do teto de " + reais(teto) + " em " + reais(disco.preco - teto));
  }

  var api = {
    chave: chave,
    reais: reais,
    pisoSuspeito: pisoSuspeito,
    Base: Base,
    calcular: calcular,
    avaliar: avaliar,
    limiteAposta: limiteAposta,
    calcularTeto: calcularTeto,
    custoEmCasa: custoEmCasa,
    mercado: mercado,
    precoEstimado: precoEstimado,
    custoDoExterior: custoDoExterior,
    contaDoExterior: contaDoExterior,
    provavelExterior: provavelExterior,
    precoComDesconto: precoComDesconto,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.Orfeu = api;
})(this);
