package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestOverlayReadsOpaqueToken(t *testing.T) {
	const token = "abcdef0123456789"
	if value, err := readOverlayToken(strings.NewReader(token + "\n")); err != nil || value != token {
		t.Fatal("expected opaque token")
	}
	for _, value := range []string{"", "invalid", strings.Repeat("x", 600), "abc def0123456789"} {
		if _, err := readOverlayToken(strings.NewReader(value)); err == nil {
			t.Fatal("unexpected token accepted")
		}
	}
}

func TestOverlayLicenseFailClosedAndRejectsRedirect(t *testing.T) {
	const token = "abcdef0123456789"
	var redirected bool
	mux := http.NewServeMux()
	mux.HandleFunc("/active", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.Header.Get("Authorization") != "Bearer "+token {
			t.Error("expected authenticated POST")
		}
		w.Write([]byte("{\"active\":true}"))
	})
	mux.HandleFunc("/inactive", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		w.Write([]byte("{\"active\":true}"))
	})
	mux.HandleFunc("/ambiguous", func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte("{\"active\":false}"))
	})
	mux.HandleFunc("/redirect", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/should-not-reach", http.StatusTemporaryRedirect)
	})
	mux.HandleFunc("/should-not-reach", func(w http.ResponseWriter, _ *http.Request) {
		redirected = true
		w.Write([]byte("{\"active\":true}"))
	})
	s := httptest.NewServer(mux)
	defer s.Close()
	c := overlayLicenseClient()
	if checkOverlay(c, s.URL+"/active", token) != overlayActive {
		t.Fatal("active subscription rejected")
	}
	for _, route := range []string{"/inactive", "/ambiguous", "/redirect", "/missing"} {
		if checkOverlay(c, s.URL+route, token) == overlayActive {
			t.Fatal("inactive or ambiguous response accepted:", route)
		}
	}
	if redirected {
		t.Fatal("license secret would be sent to redirect")
	}
}
