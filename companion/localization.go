package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"strings"
)

//go:embed names.pt-BR.json
var ptNamesJSON []byte

type ptBRNames struct {
	Heroes    map[string]string `json:"heroes"`
	Abilities map[string]string `json:"abilities"`
	Items     map[string]string `json:"items"`
}

var ptNames = func() (names ptBRNames) {
	if err := json.Unmarshal(ptNamesJSON, &names); err != nil {
		panic("Catálogo pt-BR do Overlay inválido: " + err.Error())
	}
	return
}()

func heroLabel(id string) string {
	return ptNames.Heroes[strings.TrimPrefix(id, "npc_dota_hero_")]
}

func itemLabel(id string) string {
	return ptNames.Items[strings.TrimPrefix(id, "item_")]
}

func cooldownLabel(name string) string {
	if strings.HasPrefix(name, "item_") {
		if label := itemLabel(name); label != "" {
			return label
		}
		return "Item"
	}
	if label := ptNames.Abilities[name]; label != "" {
		return label
	}
	// New post-patch IDs must not produce auto-title-cased English as if it were an official label.
	return "Habilidade"
}

func decimalBR(n float64) string { return strings.ReplaceAll(fmt.Sprintf("%.1f", n), ".", ",") }
func signedBR(n float64) string  { return strings.ReplaceAll(fmt.Sprintf("%+.1f", n), ".", ",") }
