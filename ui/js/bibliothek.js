/* Die Tour-Bibliothek — Erststart und die vier Fehlerfälle.
 *
 * Beschlossen mit Marc am 02.09.2026.
 * Diese Datei bringt genau das auf den Schirm, was `bibliothek_status()`
 * meldet, und zwar VOR allem anderen: Ohne Bibliothek gibt es kein Archiv,
 * keine Projekte, nichts. Ein halb bedienbares Fenster wäre schlimmer als
 * eine klare Ansage.
 *
 * ⚠️ Grundsatz aus der Entscheidung: Es wird NIEMALS stillschweigend eine
 * leere neue Bibliothek angelegt. Jeder Ausweg hier ist eine bewusste
 * Handlung des Nutzers.
 */
(function () {
  "use strict";

  function T(k, f) { try { return t(k, f); } catch (_) { return f; } }
  function api() { return window.pywebview.api; }

  function schale(inhalt) {
    var alt = document.getElementById("bib-gate");
    if (alt) alt.remove();
    var el = document.createElement("div");
    el.id = "bib-gate";
    el.innerHTML = '<div class="bib-gate-box">' + inhalt + "</div>";
    document.body.appendChild(el);
    return el;
  }

  function weg() {
    var el = document.getElementById("bib-gate");
    if (el) el.remove();
  }

  /* Kennungen aus core/bibliothek.py und core/umzug.py — dort gibt es keine
     Übersetzung, deshalb werden sie erst hier zu Sätzen. */
  function grundText(r) {
    var g = (r && r.grund) || "";
    if (r && r.cloud) {
      return T("bib.cloud_abgelehnt",
        "Dieser Ordner gehört zu {dienst} und ist deshalb nicht möglich.").replace("{dienst}", r.cloud);
    }
    var m = {
      kein_ordner: T("bib.g_kein_ordner", "Das ist kein Ordner."),
      eltern_fehlt: T("bib.g_eltern_fehlt", "Der übergeordnete Ordner gibt es nicht."),
      kein_schreibrecht: T("bib.g_kein_schreibrecht", "Dort darf GPS Studio nicht schreiben."),
      ziel_nicht_leer: T("bib.g_ziel_nicht_leer", "Der Zielordner ist nicht leer."),
      kopie_unvollstaendig: T("bib.g_kopie_unvollstaendig", "Die Kopie blieb unvollständig — es wurde nichts geändert."),
      sicherung_fehlt: T("bib.g_sicherung_fehlt", "Diese Sicherung gibt es nicht mehr."),
      sicherung_unmoeglich: T("bib.g_sicherung_unmoeglich", "Es ließ sich keine Sicherung anlegen — deshalb wurde abgebrochen."),
      db_unlesbar: T("bib.g_db_unlesbar", "Die kopierte Datenbank war nicht lesbar — der bisherige Bestand bleibt liegen."),
      nicht_wegraeumbar: T("bib.g_nicht_wegraeumbar", "Der alte Ordner ließ sich nicht wegräumen."),
      ziel_in_quelle: T("bib.g_ziel_in_quelle", "Der Zielordner liegt innerhalb der bisherigen Bibliothek."),
      nicht_richtbar: T("bib.g_nicht_richtbar", "Die gespeicherten Bildpfade ließen sich nicht anpassen."),
    };
    // Einzelne Datei, die beim Umzug nicht mitkam (core/umzug.py, ohne `grund`).
    if (!g && r && r.datei) return T("bib.g_datei", "Die Datei {datei} ließ sich nicht übernehmen.").replace("{datei}", r.datei);
    // 14.09.2026: Doppelstart-Ablehnung aus dem Backend bringt ihren Text schon mit.
    if ((g === "laeuft_bereits" || g === "umzug_laeuft") && r.error) return r.error;
    return m[g] || g || (r && r.error) || "?";
  }

  /* ── Zuletzt benutzte Orte (09.09.2026) ─────────────────────────────────
   * Wer bei „bereits geöffnet" oder „nicht erreichbar" einen anderen Ort
   * gewählt hat, kommt hier mit einem Klick zurück. */
  function vorherListe(st) {
    var v = (st && st.vorher) || [];
    v = v.filter(function (x) { return x && x.da; });
    if (!v.length) return "";
    return '<div class="bib-vorher"><p class="muted bib-klein">' + T("bib.zuletzt", "Zuletzt benutzte Bibliotheken:") + "</p>" +
      v.map(function (x, i) {
        return '<div class="bib-vorher-zeile"><code>' + x.pfad + '</code>' +
               '<button class="btn btn-sm" data-vorher="' + i + '">' + T("bib.oeffnen", "Öffnen") + "</button></div>";
      }).join("") + "</div>";
  }
  function vorherBinden(el, st) {
    var v = ((st && st.vorher) || []).filter(function (x) { return x && x.da; });
    el.querySelectorAll("[data-vorher]").forEach(function (b) {
      b.onclick = async function () {
        var x = v[+b.dataset.vorher]; if (!x) return;
        b.disabled = true;
        var r = await rzWarten("bibliothek_wechseln", () => api().bibliothek_wechseln(x.pfad)).catch(function () { return null; });   // 30.11.2026 — Knopf blieb sonst gesperrt
        if (r && r.ok) { weg(); location.reload(); } else { b.disabled = false; pruefen(); }
      };
    });
  }

  /* „Anderen Ort wählen …" — liegt dort schon eine Bibliothek, wird sie
   * geöffnet. Liegt dort keine, wird NACHGEFRAGT, bevor eine leere entsteht,
   * und gesagt, wo die bisherige bleibt (09.09.2026, Beta-Tester: „nun ist
   * alles leer"). */
  async function andererOrt(st) {
    var w = await api().bibliothek_ordner_waehlen(); // warte-ok: Systemdialog
    if (!w || !w.ok) return;
    if (w.vorhanden) {
      var r = await rzWarten("bibliothek_wechseln", () => api().bibliothek_wechseln(w.pfad));
      if (r && r.ok) { weg(); location.reload(); } else pruefen();
      return;
    }
    var alt = (st && st.problem && st.problem.ort) || (st && st.ort) || "";
    var el = schale(
      '<h2>' + T("bib.neu_dort_titel", "Dort ist keine Bibliothek") + "</h2>" +
      '<p>' + T("bib.neu_dort_text", "In diesem Ordner liegt keine GPS-Studio-Bibliothek. Soll dort eine neue, leere angelegt werden?") + "</p>" +
      '<div class="bib-ort"><code>' + w.pfad + "</code></div>" +
      (alt ? '<p class="muted bib-klein">' + T("bib.alte_bleibt", "Deine bisherige Bibliothek bleibt unangetastet unter {ort} und lässt sich unter Einstellungen → Bibliothek → „Zuletzt benutzt“ wieder öffnen.").replace("{ort}", alt) + "</p>" : "") +
      '<div class="bib-knoepfe">' +
      '<button class="btn" id="bib-neu-zurueck">' + T("bib.zurueck", "Zurück") + "</button>" +
      '<button class="btn btn-primary" id="bib-neu-ja">' + T("bib.neu_dort_ja", "Leere Bibliothek anlegen") + "</button></div>");
    el.querySelector("#bib-neu-zurueck").onclick = function () { pruefen(); };
    el.querySelector("#bib-neu-ja").onclick = async function () {
      var b = el.querySelector("#bib-neu-ja"); b.disabled = true;
      var r = await rzWarten("bibliothek_festlegen", () => api().bibliothek_festlegen(w.pfad)).catch(function (e) { return { ok: false, error: String(e) }; });
      if (r && r.ok) { weg(); location.reload(); } else { b.disabled = false; pruefen(); }
    };
  }

  function mb(n) {
    if (!n) return "0 MB";
    return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
  }

  /* ── Erststart ──────────────────────────────────────────────────────────
   * Drei Schritte, ausdrücklich OHNE Mapbox-Konto und ohne Cloud: Wer die
   * App zum ersten Mal öffnet, soll sie sehen, nicht sich anmelden.       */
  function onboarding(st) {
    var vorschlag = (st.problem && st.problem.vorschlag) || st.ort;
    var gewaehlt = vorschlag;
    var el = schale(
      '<h2>' + T("bib.willkommen", "Willkommen bei GPS Studio") + "</h2>" +
      '<p>' + T("bib.willkommen_text",
        "Deine Touren, Projekte und Einstellungen leben in einer Bibliothek — einem Ordner, den du selbst bestimmst. Du kannst ihn später jederzeit wechseln.") + "</p>" +
      '<div class="bib-ort"><code id="bib-ort-anzeige"></code>' +
      '<button class="btn btn-sm" id="bib-waehlen">' + T("bib.ordner_waehlen", "Anderen Ordner wählen …") + "</button></div>" +
      '<p class="bib-warn" id="bib-hinweis" hidden></p>' +
      '<p class="muted bib-klein">' + T("bib.cloud_hinweis",
        "Cloud-Ordner wie Dropbox, iCloud Drive oder OneDrive gehen nicht: Sie tauschen Dateien mitten im Schreiben aus, die Datenbank geht dabei kaputt. Externe Platten und NAS sind in Ordnung.") + "</p>" +
      '<div class="bib-knoepfe"><button class="btn btn-primary" id="bib-los">' +
      T("bib.loslegen", "Bibliothek anlegen und loslegen") + "</button></div>");

    function zeigen() {
      el.querySelector("#bib-ort-anzeige").textContent = gewaehlt;
    }
    zeigen();

    el.querySelector("#bib-waehlen").onclick = async function () {
      var r = await api().bibliothek_ordner_waehlen(); // warte-ok: Systemdialog
      if (!r || r.cancelled) return;
      var h = el.querySelector("#bib-hinweis");
      if (!r.ok) {
        h.hidden = false;
        h.textContent = grundText(r);
        return;
      }
      h.hidden = !r.nicht_leer;
      if (r.nicht_leer) {
        h.textContent = T("bib.nicht_leer",
          "Der Ordner ist nicht leer. GPS Studio legt dort eigene Unterordner an — besser einen eigenen Ordner wählen.");
      }
      gewaehlt = r.pfad;
      zeigen();
    };

    el.querySelector("#bib-los").onclick = async function () {
      var b = el.querySelector("#bib-los");
      b.disabled = true;
      b.textContent = T("bib.lege_an", "Wird angelegt …");
      var r = await rzWarten("bibliothek_festlegen", () => api().bibliothek_festlegen(gewaehlt)).catch(function (e) { return { ok: false, error: String(e) }; });
      if (r && r.ok) { weg(); location.reload(); return; }
      b.disabled = false;
      b.textContent = T("bib.loslegen", "Bibliothek anlegen und loslegen");
      var h = el.querySelector("#bib-hinweis");
      h.hidden = false;
      h.textContent = grundText(r || {});
    };
  }

  /* ── Bibliothek nicht erreichbar ────────────────────────────────────────
   * Externe Platte ab, NAS weg, Ordner umbenannt. Anhalten und sagen, was
   * los ist — mit den zwei Auswegen, die es wirklich gibt.               */
  function fehlt(st) {
    var el = schale(
      '<h2>' + T("bib.fehlt_titel", "Bibliothek nicht erreichbar") + "</h2>" +
      '<p>' + T("bib.fehlt_text",
        "GPS Studio findet deine Bibliothek gerade nicht. Wenn sie auf einer externen Platte oder einem Netzlaufwerk liegt: anschließen beziehungsweise verbinden und erneut suchen.") + "</p>" +
      '<div class="bib-ort"><code>' + (st.problem.ort || "") + "</code></div>" +
      '<p class="muted bib-klein">' + T("bib.fehlt_beruhigung",
        "Es wurde nichts gelöscht und nichts neu angelegt. Deine Daten liegen dort, wo sie waren.") + "</p>" +
      vorherListe(st) +
      '<div class="bib-knoepfe">' +
      '<button class="btn btn-primary" id="bib-nochmal">' + T("bib.erneut_suchen", "Erneut suchen") + "</button>" +
      '<button class="btn" id="bib-anderer">' + T("bib.anderer_ort", "Anderen Ort wählen …") + "</button></div>");
    el.querySelector("#bib-nochmal").onclick = async function () {
      var r = await rzWarten("bibliothek_erneut", () => api().bibliothek_erneut()).catch(function () { return null; });
      if (r && r.ok) { weg(); location.reload(); } else pruefen();
    };
    el.querySelector("#bib-anderer").onclick = function () { andererOrt(st); };
    vorherBinden(el, st);
  }

  /* ── Ortsangabe der Bibliothek gerade nicht lesbar (30.11.2026) ─────────
   * Die kleine Datei, die sich merkt, wo die Bibliothek liegt, war beim Start gesperrt (Virenscanner, Sicherung).
   * Früher hielt die App das für den ersten Start und bot an, eine neue Bibliothek anzulegen. */
  function zeigerGesperrt(st) {
    var el = schale(
      '<h2>' + T("bib.zeiger_gesperrt_titel", "Bibliothek gerade nicht lesbar") + "</h2>" +
      '<p>' + T("bib.zeiger_gesperrt_text",
        "GPS Studio konnte gerade nicht nachlesen, wo deine Bibliothek liegt — die Datei ist von einem anderen Programm gesperrt (oft ein Virenscanner oder eine Sicherung). Bitte kurz warten und erneut versuchen.") + "</p>" +
      '<p class="muted bib-klein">' + T("bib.fehlt_beruhigung",
        "Es wurde nichts gelöscht und nichts neu angelegt. Deine Daten liegen dort, wo sie waren.") + "</p>" +
      '<div class="bib-knoepfe">' +
      '<button class="btn btn-primary" id="bib-nochmal">' + T("bib.erneut_versuchen", "Erneut versuchen") + "</button></div>");
    el.querySelector("#bib-nochmal").onclick = async function () {
      var r = await rzWarten("bibliothek_erneut", () => api().bibliothek_erneut()).catch(function () { return null; });
      if (r && r.ok) { weg(); location.reload(); } else pruefen();
    };
  }
  /** Hinweis nach dem Start: die Ortsangabe war beschädigt (wiederhergestellt oder nicht). Einmal je Sitzung. */
  var _zeigerHinweisGezeigt = false;
  function zeigerHinweis(st) {
    var h = st && st.hinweis;
    if (!h || _zeigerHinweisGezeigt || typeof toast !== "function") return;
    _zeigerHinweisGezeigt = true;
    if (h.art === "zeiger_wiederhergestellt") toast(T("bib.zeiger_wiederhergestellt",
      "Die Ortsangabe deiner Bibliothek war beschädigt und wurde aus einer Sicherung wiederhergestellt. Es ist alles da."), "warn", 15000);
    else if (h.art === "zeiger_kaputt") toast(T("bib.zeiger_kaputt",
      "Die Ortsangabe deiner Bibliothek war beschädigt und ließ sich nicht wiederherstellen. Wähle den Ordner deiner Bibliothek bitte neu aus — deine Daten liegen weiter dort."), "warn", 20000);
  }

  /* ── Von einer anderen Instanz belegt (Riegel 2) ────────────────────── */
  function belegt(st) {
    var v = st.problem.belegt_von || {};
    var el = schale(
      '<h2>' + T("bib.belegt_titel", "Bibliothek ist bereits geöffnet") + "</h2>" +
      '<p>' + T("bib.belegt_text",
        "Eine andere GPS-Studio-Instanz hat diese Bibliothek offen. Zwei gleichzeitig würden sich gegenseitig die Daten überschreiben.") + "</p>" +
      '<div class="bib-ort"><code>' + (st.problem.ort || "") + "</code></div>" +
      (v.rechner ? '<p class="muted bib-klein">' + T("bib.belegt_von", "Geöffnet von {rechner}, seit {seit}.")
        .replace("{rechner}", v.rechner).replace("{seit}", (v.seit || "").replace("T", " ")) + "</p>" : "") +
      vorherListe(st) +
      '<p class="muted bib-klein">' + T("bib.belegt_hinweis",
        "Wurde GPS Studio zuletzt nicht sauber beendet (Absturz, Rechner aus, Netzlaufwerk weg), ist die Sperre nur ein Überbleibsel. Dann: „Trotzdem öffnen“.") + "</p>" +
      '<div class="bib-knoepfe">' +
      '<button class="btn btn-primary" id="bib-nochmal">' + T("bib.erneut_suchen", "Erneut suchen") + "</button>" +
      '<button class="btn" id="bib-uebernehmen">' + T("bib.uebernehmen", "Trotzdem öffnen …") + "</button>" +
      '<button class="btn" id="bib-anderer">' + T("bib.anderer_ort", "Anderen Ort wählen …") + "</button></div>");
    el.querySelector("#bib-nochmal").onclick = async function () {
      var r = await rzWarten("bibliothek_erneut", () => api().bibliothek_erneut()).catch(function () { return null; });
      if (r && r.ok) { weg(); location.reload(); } else pruefen();
    };
    el.querySelector("#bib-anderer").onclick = function () { andererOrt(st); };
    vorherBinden(el, st);
    // 09.09.2026 (Beta-Tester, 12 Stunden ausgesperrt): die Sperre übernehmen —
    // nach einer klaren Rückfrage, weil zwei offene Instanzen Daten kosten.
    el.querySelector("#bib-uebernehmen").onclick = function () {
      var e2 = schale(
        '<h2>' + T("bib.uebernehmen_titel", "Sperre übernehmen?") + "</h2>" +
        '<p>' + T("bib.uebernehmen_text",
          "Nur wenn du sicher bist, dass kein anderes GPS Studio diese Bibliothek gerade offen hat — auch nicht auf einem anderen Rechner. Zwei gleichzeitig würden sich gegenseitig die Daten überschreiben.") + "</p>" +
        '<div class="bib-ort"><code>' + (st.problem.ort || "") + "</code></div>" +
        '<div class="bib-knoepfe">' +
        '<button class="btn" id="bib-ueb-zurueck">' + T("bib.zurueck", "Zurück") + "</button>" +
        '<button class="btn btn-primary" id="bib-ueb-ja">' + T("bib.uebernehmen_ja", "Ja, Sperre übernehmen und öffnen") + "</button></div>");
      e2.querySelector("#bib-ueb-zurueck").onclick = function () { pruefen(); };
      e2.querySelector("#bib-ueb-ja").onclick = async function () {
        var b = e2.querySelector("#bib-ueb-ja"); b.disabled = true;
        var r = await rzWarten("bibliothek_uebernehmen", () => api().bibliothek_uebernehmen()).catch(function () { return null; });
        if (r && r.ok) { weg(); location.reload(); } else { b.disabled = false; pruefen(); }
      };
    };
  }

  /* ── Datenbank defekt (Riegel 3) ────────────────────────────────────── */
  function defekt(st) {
    var sich = st.problem.sicherungen || [];
    var liste = sich.length
      ? sich.map(function (s) {
          return '<label class="bib-sicherung"><input type="radio" name="bib-sich" value="' + s.datei + '">' +
                 "<span>" + (s.zeit || "").replace("T", " ") + " · " + mb(s.groesse) +
                 (s.heil ? "" : " ⚠") + "</span></label>";
        }).join("")
      : '<p class="bib-warn">' + T("bib.keine_sicherung",
          "Es liegt keine Sicherung vor. Wende dich bitte an den Support, bevor du etwas löschst.") + "</p>";
    var el = schale(
      '<h2>' + T("bib.defekt_titel", "Die Archiv-Datenbank ist beschädigt") + "</h2>" +
      '<p>' + T("bib.defekt_text",
        "Die Datenbank deiner Bibliothek lässt sich nicht lesen. Deine Trackdateien sind davon nicht betroffen — nur der Index. Du kannst eine Sicherung zurückholen; die beschädigte Datei wird dabei nicht gelöscht, sondern beiseitegelegt.") + "</p>" +
      '<div class="bib-sicherungen">' + liste + "</div>" +
      vorherListe(st) +
      '<div class="bib-knoepfe">' +
      (sich.length ? '<button class="btn btn-primary" id="bib-zurueck">' +
        T("bib.sicherung_zurueck", "Ausgewählte Sicherung zurückholen") + "</button>" : "") +
      '<button class="btn" id="bib-anderer">' + T("bib.anderer_ort", "Anderen Ort wählen …") + "</button></div>");
    var b = el.querySelector("#bib-zurueck");
    if (b) b.onclick = async function () {
      var w = el.querySelector('input[name="bib-sich"]:checked');
      if (!w) return;
      b.disabled = true;
      var r = await rzWarten("bibliothek_wiederherstellen", () => api().bibliothek_wiederherstellen(w.value)).catch(function () { return null; });
      if (r && r.ok) { weg(); location.reload(); } else { b.disabled = false; pruefen(); }
    };
    el.querySelector("#bib-anderer").onclick = function () { andererOrt(st); };
    vorherBinden(el, st);
  }

  /* ── Umzug fehlgeschlagen ───────────────────────────────────────────── */
  /* ── Umzug: sichtbar, mit Fortschritt ────────────────────────────────
     02.09.2026 (Beta-Tester mit NAS: „die Migration dauert sehr lange"):
     Der Umzug lief vorher, bevor es ein Fenster gab. Wer seine Touren auf
     einem NAS hat, sah minutenlang gar nichts. Jetzt meldet sich dieser
     Schirm ZUERST, stößt den Umzug an und zeigt, wo er steht. */
  var SCHRITTE = {
    start:      "Wird vorbereitet …",
    sichern:    "Sicherung wird angelegt …",
    aufnehmen:  "Touren werden in die Bibliothek kopiert …",
    pruefen:    "Bibliothek wird geprüft …",
    aufraeumen: "Alter Ort wird aufgeräumt …",
    fertig:     "Fertig.",
  };
  function umzugLaeuft(st) {
    var ziel = (st.problem && st.problem.ziel) || "";
    var el = schale(
      '<h2>' + T("bib.umzug_lauf_titel", "Deine Daten ziehen um") + "</h2>" +
      '<p>' + T("bib.umzug_lauf_text",
        "GPS Studio legt einmalig eine Bibliothek an und kopiert deinen Bestand hinein. Es wird nichts gelöscht — der bisherige Ort wird nur umbenannt. Liegen deine Touren auf einer Netzwerkplatte, kann das ein paar Minuten dauern.") + "</p>" +
      '<div class="bib-ort"><code>' + ziel + "</code></div>" +
      '<div class="bib-fortschritt"><div class="bib-fortschritt-balken" id="bib-umzug-bar"></div></div>' +
      '<p class="muted bib-klein" id="bib-umzug-schritt">' +
        T("bib.umzug_schritt_start", "Wird vorbereitet …") + "</p>");
    var bar = el.querySelector("#bib-umzug-bar");
    var txt = el.querySelector("#bib-umzug-schritt");
    api().bibliothek_umzug_starten().catch(function (e) {
      try { applog("error", "[bib] Umzug-Start: " + e); } catch (_) {}
    });
    var tick = setInterval(async function () {
      var r;
      try { r = await api().bibliothek_umzug_lauf(); } catch (_) { return; }
      if (!r) return;
      if (bar) bar.style.width = Math.round((r.anteil || 0) * 100) + "%";
      if (txt) {
        // Beim Kopieren meldet core/umzug.py den Ordnernamen als Schritt
        // (import, sessions …) — den gibt es nicht als Text, das ist „aufnehmen".
        var s = SCHRITTE[r.schritt] ? r.schritt : (r.schritt ? "aufnehmen" : "start");
        txt.textContent = T("bib.umzug_schritt_" + s, SCHRITTE[s]);
      }
      if (r.fertig) {
        clearInterval(tick);
        // Fertig oder gescheitert — in beiden Fällen entscheidet der frische
        // Status, welcher Schirm jetzt dran ist.
        location.reload();
      }
    }, 700);
  }

  function umzugKaputt(st) {
    var b = st.problem.bericht || {};
    var gruende = (b.probleme || []).map(function (x) {
      return "<li>" + (x.was || "") + ": " + grundText(x) + "</li>";
    }).join("");
    schale(
      '<h2>' + T("bib.umzug_fehler_titel", "Der Umzug ist nicht durchgelaufen") + "</h2>" +
      '<p>' + T("bib.umzug_fehler_text",
        "GPS Studio wollte deinen bisherigen Bestand in eine Bibliothek umziehen und hat abgebrochen. Es wurde nichts gelöscht — dein bisheriger Bestand liegt unverändert an seinem Platz.") + "</p>" +
      (gruende ? "<ul class='bib-warn'>" + gruende + "</ul>" : "") +
      (b.sicherung ? '<p class="muted bib-klein">' + T("bib.umzug_sicherung", "Sicherung liegt in: ") +
        "<code>" + b.sicherung + "</code></p>" : ""));
  }

  /* ── Umzug gelungen: einmal zeigen, was passiert ist ────────────────── */
  /* `erzwingen`: aus den Einstellungen heraus wird der Bericht auch dann
     gezeigt, wenn er beim Start schon einmal weggeklickt wurde. */
  function umzugBericht(b, erzwingen) {
    if (!b || !b.ok) return;
    if (!erzwingen) {
      try {
        if (localStorage.getItem("rz-umzug-gesehen") === (b.beendet || "1")) return;
      } catch (_) {}
    }
    var zeilen = (b.verschoben || []).map(function (x) {
      return "<li>" + x.was + " · " + x.n + "</li>";
    }).join("");
    var el = schale(
      '<h2>' + T("bib.umzug_ok_titel", "Deine Daten sind umgezogen") + "</h2>" +
      '<p>' + T("bib.umzug_ok_text",
        "GPS Studio bewahrt Touren und Projekte ab jetzt in einer Bibliothek auf. Dein bisheriger Bestand ist vollständig dorthin gewandert.") + "</p>" +
      '<div class="bib-ort"><code>' + (b.ort || "") + "</code></div>" +
      (zeilen ? "<ul class='bib-klein'>" + zeilen + "</ul>" : "") +
      '<p class="muted bib-klein">' + T("bib.umzug_ok_alt",
        "Der alte Bestand wurde nicht gelöscht, sondern nur umbenannt — falls doch etwas fehlt, ist es noch da.") + "</p>" +
      // Der Ort ist frei wählbar — das gehört HIERHIN gesagt, solange man
      // gerade darüber nachdenkt, und nicht nur ins Handbuch.
      '<p class="bib-klein">' + T("bib.umzug_ok_ort",
        "Dieser Ort ist frei wählbar. Wenn deine Touren lieber auf einer externen Platte oder einem Netzlaufwerk liegen sollen, kannst du die Bibliothek gleich hier verschieben — GPS Studio zieht sie dann wirklich um und fängt nicht neu an.") + "</p>" +
      '<p class="muted bib-klein">' + T("bib.umzug_ok_spaeter",
        "Später findest du das unter Einstellungen → Bibliothek → „An anderen Ort verschieben …“. Dort steht auch dieser Bericht wieder zur Verfügung.") + "</p>" +
      '<p class="bib-warn" id="bib-umz-hinweis" hidden></p>' +
      '<div class="bib-knoepfe">' +
      '<button class="btn btn-primary" id="bib-ok">' + T("common.ok", "Alles klar") + "</button>" +
      '<button class="btn" id="bib-umz">' + T("bib.umziehen", "An anderen Ort verschieben …") + "</button>" +
      "</div>");
    el.querySelector("#bib-ok").onclick = function () {
      try { localStorage.setItem("rz-umzug-gesehen", b.beendet || "1"); } catch (_) {}
      weg();
    };
    el.querySelector("#bib-umz").onclick = async function () {
      var knopf = el.querySelector("#bib-umz");
      var h = el.querySelector("#bib-umz-hinweis");
      var w = await api().bibliothek_ordner_waehlen(); // warte-ok: Systemdialog
      if (!w || w.cancelled) return;
      if (!w.ok) { h.hidden = false; h.textContent = grundText(w); return; }
      knopf.disabled = true;
      knopf.textContent = T("bib.zieht_um", "Wird verschoben …");
      var r = await rzWarten("bibliothek_umziehen", () => api().bibliothek_umziehen(w.pfad)).catch(function (e) { return { ok: false, error: String(e) }; });
      if (r && r.ok) {
        try { localStorage.setItem("rz-umzug-gesehen", b.beendet || "1"); } catch (_) {}
        location.reload();
        return;
      }
      knopf.disabled = false;
      knopf.textContent = T("bib.umziehen", "An anderen Ort verschieben …");
      h.hidden = false;
      h.textContent = grundText(r || {});
    };
  }

  async function pruefen() {
    var st;
    try {
      st = await api().bibliothek_status();
    } catch (e) {
      try { applog("error", "[bib] Status nicht abrufbar: " + e); } catch (_) {}
      return;
    }
    window.rzBibStatus = st;
    try { zeigerHinweis(st); } catch (_) {}
    if (st.bereit) { weg(); umzugBericht(st.umzug); return; }
    var art = (st.problem && st.problem.art) || "fehlt";
    if (art === "erststart") onboarding(st);
    else if (art === "zeiger_gesperrt") zeigerGesperrt(st);
    else if (art === "belegt") belegt(st);
    else if (art === "defekt") defekt(st);
    else if (art === "umzug") umzugKaputt(st);
    else if (art === "umzug_wartet") umzugLaeuft(st);
    else fehlt(st);
  }

  window.rzBibPruefen = pruefen;

  /** Den Umzugsbericht noch einmal ansehen (Einstellungen → Bibliothek).
   *  Holt ihn frisch, weil er nach einem Neustart nur noch in der
   *  Bibliothek liegt und nicht mehr im Speicher dieser Sitzung. */
  window.rzBibUmzugZeigen = async function () {
    try {
      const st = await api().bibliothek_status();
      if (st && st.umzug) { umzugBericht(st.umzug, true); return true; }
    } catch (e) {
      try { applog("warn", "[bib] Umzugsbericht: " + e); } catch (_) {}
    }
    return false;
  };
})();
