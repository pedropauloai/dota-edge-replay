package main

import (
	"strings"
	"syscall"
	"testing"
)

func TestLeTextoDoRegistroDoWindows(t *testing.T) {
	const janela = `SOFTWARE\Microsoft\Windows NT\CurrentVersion`
	if name := registryString(syscall.HKEY_LOCAL_MACHINE, janela, "ProductName"); !strings.Contains(name, "Windows") {
		t.Fatalf("ProductName = %q", name)
	}
	if registryString(syscall.HKEY_LOCAL_MACHINE, janela, "FormulaDotaNaoExiste") != "" || registryString(syscall.HKEY_CURRENT_USER, `Software\FormulaDotaNaoExiste`, "SteamPath") != "" {
		t.Fatal("valor ausente precisa voltar vazio")
	}
}
