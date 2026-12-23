package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// O que o overlay faz no meio da partida quando algo em volta falha: o site, o Dota ou a pasta da Steam.

// Todas as metas de item do próprio herói saem da lista quando o item é comprado, com os textos em português.
func TestMetaDeItemSaiDepoisDaCompra(t *testing.T) {
	s := &server{cfg: config{Role: 1}, engine: &Engine{}}
	if err := json.Unmarshal(buildsJSON, &s.builds); err != nil {
		t.Fatal(err)
	}
	for key, item := range s.builds.Items {
		if label := itemLabel(key); label != "" {
			item.Name = label
		}
		s.builds.Items[key] = item
	}
	var profiles struct {
		Heroes map[string]Profile `json:"heroes"`
	}
	if err := json.Unmarshal(profilesJSON, &profiles); err != nil { // o arquivo do aplicativo, não o do gerador
		t.Fatal(err)
	}
	metas := map[string]Note{}
	for _, p := range profiles.Heroes {
		for _, n := range p.Own {
			metas[n.Short] = n
		}
		for _, r := range p.ByRole {
			for _, n := range r.Own {
				metas[n.Short] = n
			}
		}
	}
	vistas := 0
	for _, n := range metas {
		if n.Kind != "own_item" {
			continue
		}
		vistas++
		m := ownNotePattern.FindStringSubmatch(n.Short)
		if m == nil || len(s.itemsNamed(m[1])) == 0 {
			t.Fatalf("meta sem item no catálogo: %q", n.Short)
		}
		s.owned = map[string]bool{}
		if s.ownNoteDone(n) {
			t.Fatalf("a meta sumiu antes da compra: %q", n.Short)
		}
		for _, key := range s.itemsNamed(m[1]) {
			s.owned = map[string]bool{key: true}
			if !s.ownNoteDone(n) {
				t.Fatalf("item comprado (%s) e a meta continua: %q", key, n.Short)
			}
		}
	}
	if vistas < 100 {
		t.Fatalf("poucas metas de item lidas: %d", vistas)
	}
	s.owned = map[string]bool{"power_treads": true}
	if !s.ownNoteDone(Note{Kind: "own_item", Short: "Você: a meta habitual é ter " + s.builds.Items["phase_boots"].Name + " até 5:30"}) {
		t.Fatal("quem já usa outra bota continua recebendo a meta da primeira")
	}
}

// O Fragmento de Aghanim é consumido na compra: não fica em nenhum espaço do inventário, e o jogo avisa pelo herói.
func TestFragmentoCompradoConta(t *testing.T) {
	var s Snapshot
	if err := json.Unmarshal([]byte(`{"hero":{"aghanims_shard":true,"aghanims_scepter":false},"items":{"slot0":{"name":"item_blink"}}}`), &s); err != nil {
		t.Fatal(err)
	}
	if o := Owned(&s); !o["aghanims_shard"] || o["ultimate_scepter"] || !o["blink"] {
		t.Fatalf("itens: %v", o)
	}
}

// Dota fechado no meio da partida para de mandar dados: a tela precisa ser avisada, uma vez, para sumir.
func TestTelaSabeQueODotaFechou(t *testing.T) {
	ch := make(chan []byte, 8)
	s := &server{cfg: config{Role: 1, Hotkeys: map[string]string{}}, engine: &Engine{}, subs: map[chan []byte]bool{ch: true},
		state: "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS", lastSeen: time.Now()}
	s.checkFeed(time.Now())
	if len(ch) != 0 {
		t.Fatal("aviso com o jogo aberto")
	}
	later := time.Now().Add(feedTimeout + time.Second)
	s.lastSeen = s.lastSeen.Add(-feedTimeout - time.Second)
	s.checkFeed(later)
	s.checkFeed(later.Add(time.Minute))
	if len(ch) != 1 {
		t.Fatalf("a tela recebeu %d avisos, quero 1", len(ch))
	}
	var msg struct {
		Type string
		Data struct{ Connected bool }
	}
	if err := json.Unmarshal(<-ch, &msg); err != nil || msg.Type != "status" || msg.Data.Connected {
		t.Fatalf("aviso errado: %+v %v", msg, err)
	}
}

// Partida local (bots, teste de herói) vem sempre com o número 0: a segunda não pode herdar os inimigos da primeira.
// Partida com número não perde a escalação quando o jogador cai e volta.
func TestSegundaPartidaContraBotsComecaLimpa(t *testing.T) {
	s := &server{cfg: config{Role: 1, Hotkeys: map[string]string{}}, engine: &Engine{}, subs: map[chan []byte]bool{}}
	passa := func(id, fase string, relogio int) {
		s.handle(&Snapshot{Map: &MapState{MatchID: id, GameState: "DOTA_GAMERULES_STATE_" + fase, Clock: relogio}})
	}
	passa("0", "HERO_SELECTION", 40)
	passa("0", "STRATEGY_TIME", 70)
	primeira := s.match
	s.enemies = []string{"axe", "puck", "lion", "lina", "tidehunter"} // lidos da tela na estratégia
	passa("0", "PRE_GAME", -90)
	passa("0", "GAME_IN_PROGRESS", 0)
	passa("0", "GAME_IN_PROGRESS", 1800)
	passa("0", "POST_GAME", 1805)
	if len(s.enemies) != 5 || s.match != primeira {
		t.Fatalf("a escalação sumiu no meio da partida: %v", s.enemies)
	}
	s.handle(&Snapshot{}) // de volta ao menu
	passa("0", "HERO_SELECTION", 0)
	if len(s.enemies) != 0 || s.match == primeira || s.match == "" {
		t.Fatalf("a segunda partida herdou os inimigos da primeira: %v (%s)", s.enemies, s.match)
	}
	s.enemies = []string{"axe"}
	passa("0", "PRE_GAME", -90)
	if len(s.enemies) != 1 {
		t.Fatal("o começo da segunda partida apagou a escalação")
	}
	passa("8012345679", "GAME_IN_PROGRESS", 600)
	s.enemies = []string{"axe"}
	passa("8012345679", "WAIT_FOR_PLAYERS_TO_LOAD", 0)
	passa("8012345679", "GAME_IN_PROGRESS", 700)
	if len(s.enemies) != 1 || s.match != "8012345679" {
		t.Fatal("cair e voltar para a mesma partida apagou a escalação")
	}
}

// Uma falha do site no meio da partida não derruba quem já estava confirmado; uma recusa derruba na hora.
func TestFalhaDoSiteNaoDerrubaAPartida(t *testing.T) {
	const token = "abcdef0123456789"
	resposta := http.StatusOK
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(resposta)
		_, _ = w.Write([]byte(`{"active":true}`))
	}))
	defer site.Close()
	client := overlayLicenseClient()
	for status, want := range map[int]overlayStatus{
		200: overlayActive, 401: overlayDenied, 403: overlayDenied, 429: overlayUnknown, 500: overlayUnknown, 503: overlayUnknown,
	} {
		resposta = status
		if got := checkOverlay(client, site.URL, token); got != want {
			t.Fatalf("HTTP %d: %v, quero %v", status, got, want)
		}
	}
	if got := checkOverlay(client, "http://127.0.0.1:1", token); got != overlayUnknown {
		t.Fatalf("sem rede: %v", got)
	}

	inicio := time.Unix(0, 0)
	g := overlayGate{confirmed: inicio}
	if !g.keep(overlayUnknown, inicio.Add(overlayGrace-time.Second)) || g.keep(overlayUnknown, inicio.Add(overlayGrace)) {
		t.Fatal("a tolerância precisa durar exatamente o prazo")
	}
	if !g.keep(overlayActive, inicio.Add(30*time.Minute)) || !g.keep(overlayUnknown, inicio.Add(30*time.Minute+overlayGrace-time.Second)) {
		t.Fatal("cada confirmação precisa renovar o prazo")
	}
	if g.keep(overlayDenied, inicio.Add(30*time.Minute+time.Second)) {
		t.Fatal("recusa do site não tem tolerância")
	}
}

// Steam instalada fora do disco C: o registro do Windows diz onde ela está.
func TestAchaODotaNaPastaDaSteamDoRegistro(t *testing.T) {
	raiz := t.TempDir()
	outra := filepath.Join(raiz, "biblioteca")
	cfg := filepath.Join(outra, "steamapps", "common", "dota 2 beta", "game", "dota", "cfg")
	if err := os.MkdirAll(cfg, 0o755); err != nil {
		t.Fatal(err)
	}
	steam := filepath.Join(raiz, "Steam")
	if err := os.MkdirAll(filepath.Join(steam, "steamapps"), 0o755); err != nil {
		t.Fatal(err)
	}
	vdf, _ := json.Marshal(outra)
	if err := os.WriteFile(filepath.Join(steam, "steamapps", "libraryfolders.vdf"), []byte("\"libraryfolders\"\n{\n\t\"1\"\n\t{\n\t\t\"path\"\t\t"+string(vdf)+"\n\t}\n}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	antes := steamFromRegistry
	defer func() { steamFromRegistry = antes }()
	t.Setenv("HOME", raiz)
	steamFromRegistry = func() string { return "" }
	if _, err := install("", 4700, "token"); err == nil {
		t.Skip("este computador tem o Dota 2 na pasta padrão")
	}
	steamFromRegistry = func() string { return steam }
	if path, err := install("", 4700, "token"); err != nil || filepath.Dir(filepath.Dir(path)) != cfg {
		t.Fatalf("config em %q, erro %v", path, err)
	}
}
