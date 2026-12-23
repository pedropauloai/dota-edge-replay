package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"time"
)

// Only the Windows package sets this at build time. The standalone development
// companion remains available for local work; the shipped EXE checks independently.
var requireOverlayLicense string

const overlayLicenseCheckURL = "https://www.formuladota.com.br/api/overlay/license/check"
const overlayLicenseInterval = 60 * time.Second

var overlayTokenPattern = regexp.MustCompile("^[A-Za-z0-9_.~-]{16,512}$")

func readOverlayToken(stdin io.Reader) (string, error) {
	s := bufio.NewScanner(stdin)
	s.Buffer(make([]byte, 544), 544)
	if !s.Scan() || !overlayTokenPattern.MatchString(s.Text()) {
		return "", errors.New("ativação indisponível")
	}
	return s.Text(), nil
}

// overlayStatus is what one check says about the subscription.
type overlayStatus int

const (
	overlayUnknown overlayStatus = iota // the site did not answer: that says nothing about the subscription
	overlayActive
	overlayDenied // expired, cancelled, or another computer was activated
)

// overlayGrace is how long a subscription the site already confirmed outlives a silent site: about one match, so an
// outage never takes the overlay down in the middle of it. Opening the overlay still needs an answer.
const overlayGrace = time.Hour

// overlayGate remembers when the site last confirmed the subscription.
type overlayGate struct{ confirmed time.Time }

// keep reports whether the program goes on after one more check.
func (g *overlayGate) keep(status overlayStatus, now time.Time) bool {
	switch status {
	case overlayActive:
		g.confirmed = now
		return true
	case overlayDenied:
		return false
	}
	return now.Sub(g.confirmed) < overlayGrace
}

func checkOverlay(client *http.Client, endpoint, token string) overlayStatus {
	if !overlayTokenPattern.MatchString(token) {
		return overlayDenied
	}
	req, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewBufferString("{}"))
	if err != nil {
		return overlayUnknown
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return overlayUnknown
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized, http.StatusForbidden:
		return overlayDenied
	default:
		return overlayUnknown
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 16385))
	var result struct{ Active *bool }
	if err != nil || len(body) > 16384 || json.Unmarshal(body, &result) != nil || result.Active == nil {
		return overlayUnknown
	}
	if !*result.Active {
		return overlayDenied
	}
	return overlayActive
}

func overlayLicenseClient() *http.Client {
	return &http.Client{
		Timeout:       9 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
	}
}
