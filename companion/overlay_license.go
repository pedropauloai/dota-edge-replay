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

func isOverlayActive(client *http.Client, endpoint, token string) bool {
	if !overlayTokenPattern.MatchString(token) {
		return false
	}
	req, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewBufferString("{}"))
	if err != nil {
		return false
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return false
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 16385))
	var result struct{ Active bool }
	return err == nil && len(body) <= 16384 && json.Unmarshal(body, &result) == nil && result.Active
}

func overlayLicenseClient() *http.Client {
	return &http.Client{
		Timeout:       9 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
	}
}
