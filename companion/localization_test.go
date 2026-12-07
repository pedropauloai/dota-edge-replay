package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestNativeLocalizationFixture(t *testing.T) {
	heroes, items := loadHeroes()
	if len(heroes) != 127 || heroes["axe"].Name != "Axe" || items["black_king_bar"].Name != "Bastão Preto da Realeza" {
		t.Fatalf("catálogo incompleto: %d heróis, BKB: %+v", len(heroes), items["black_king_bar"])
	}
	for hero, value := range heroes {
		for _, skill := range value.Skills {
			if skill.Name == "Habilidade" {
				t.Fatalf("habilidade sem rótulo verificado: %s/%s", hero, skill.ID)
			}
		}
	}
	if cooldownLabel("future_hero_new_ability") != "Habilidade" || cooldownLabel("item_future_item") != "Item" {
		t.Fatal("fallback precisa ser neutro e em pt-BR")
	}
	profiles, _, general := loadProfiles()
	var guide struct {
		Heroes map[string]Guide `json:"heroes"`
	}
	if err := json.Unmarshal(guidesJSON, &guide); err != nil {
		t.Fatal(err)
	}
	s := &server{
		cfg: config{Role: 5, Level: "full", Scale: 1, Opacity: 1, Cats: map[string]bool{}}, heroes: heroes, items: items, guides: guide.Heroes,
		engine: &Engine{Role: 5, Rules: loadRules(), Tips: loadTips(general), Profiles: profiles},
		roles:  map[string]int{}, carried: map[string][]string{"axe": {"black_king_bar"}},
		enemies: []string{"axe", "puck", "lion"}, allies: []string{"jakiro"}, want: "ancient_apparition",
		match: "fixture-pt-br", clock: 465, lastSeen: time.Now(), state: "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS",
		hero: "npc_dota_hero_ancient_apparition",
	}
	if err := json.Unmarshal(draftJSON, &s.draft); err != nil {
		t.Fatal(err)
	}
	s.draft.idx = map[string]int{}
	for i, id := range s.draft.Order {
		s.draft.idx[id] = i
	}
	state := &Snapshot{}
	if err := json.Unmarshal([]byte(`{"map":{"clock_time":465,"matchid":"fixture-pt-br","game_state":"DOTA_GAMERULES_STATE_GAME_IN_PROGRESS"},"hero":{"name":"npc_dota_hero_ancient_apparition"},"abilities":{"ability0":{"name":"ancient_apparition_ice_blast","level":1,"ultimate":true,"cooldown":4}},"items":{"slot0":{"name":"item_blink","cooldown":8}}}`), state); err != nil {
		t.Fatal(err)
	}
	s.cds = Cooldowns(state)
	if s.cds[0].Label != "Explosão de Gelo" || s.cds[1].Label != "Adaga de Translocação" {
		t.Fatalf("HUD: %+v", s.cds)
	}

	s.engine.Update(state)
	if !s.start("axe_culling_blade") || !s.start("item_black_king_bar:axe") {
		t.Fatal("fixture de anotações não iniciou")
	}
	var skillAlert, itemAlert string
	for _, timer := range s.engine.enemy {
		if strings.Contains(timer.done, "Lâmina de Abate") {
			skillAlert = timer.done
		}
		if strings.Contains(timer.done, "Bastão Preto da Realeza") {
			itemAlert = timer.done
		}
	}
	if !strings.Contains(skillAlert, "pode estar disponível") || !strings.Contains(itemAlert, "pode estar disponível") {
		t.Fatalf("avisos: %q / %q", skillAlert, itemAlert)
	}

	mux := http.NewServeMux()
	s.routes(mux)
	for path, word := range map[string]string{"/": "nova combinação", "/overlay": "início da partida"} {
		page := httptest.NewRecorder()
		mux.ServeHTTP(page, httptest.NewRequest(http.MethodGet, path, nil))
		if page.Code != http.StatusOK || page.Header().Get("Content-Type") != "text/html; charset=utf-8" || !strings.Contains(page.Body.String(), word) {
			t.Fatalf("charset ou acentuação não preservados em %s: %d %q", path, page.Code, page.Header().Get("Content-Type"))
		}
	}
	readRoute := func(path string) string {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	hud := json.RawMessage(readRoute("/api/state"))
	suggestions := string(hud)
	if !strings.Contains(suggestions, "de vitórias") || strings.Contains(suggestions, "win rate") {
		t.Fatalf("sugestões sem pt-BR: %s", suggestions)
	}
	labels := json.RawMessage(readRoute("/api/heroes"))
	if !strings.Contains(string(labels), "Lâmina de Abate") {
		t.Fatal("catálogo local da interface sem nome pt-BR")
	}
	guides := json.RawMessage(readRoute("/api/guide"))
	if !strings.Contains(string(guides), "partidas") || strings.Contains(string(guides), "top-bracket games") {
		t.Fatal("guia local sem pt-BR")
	}
	bad := httptest.NewRecorder()
	mux.ServeHTTP(bad, httptest.NewRequest(http.MethodPost, "/api/settings", strings.NewReader("{}")))
	if bad.Code != http.StatusBadRequest || !strings.Contains(bad.Body.String(), "Solicitação inválida") {
		t.Fatalf("erro local: %d %s", bad.Code, bad.Body.String())
	}

	if output := os.Getenv("OVERLAY_PTBR_TEST_OUTPUT"); output != "" {
		b, err := json.Marshal(map[string]any{"hud": hud, "labels": labels, "guides": guides, "skillAlert": skillAlert, "itemAlert": itemAlert})
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(output, b, 0600); err != nil {
			t.Fatal(err)
		}
	}
}
