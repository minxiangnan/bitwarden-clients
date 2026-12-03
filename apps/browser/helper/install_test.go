package main

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDiscoverReadsChromeAndFirefox(t *testing.T) {
	home := t.TempDir()
	ext := filepath.Join(home, "unpacked")
	if err := os.Mkdir(ext, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(ext, "manifest.json"), []byte(chromeManifest("1")), 0o644); err != nil {
		t.Fatal(err)
	}
	profile := filepath.Join(home, "chrome", "Default")
	if err := os.MkdirAll(profile, 0o755); err != nil {
		t.Fatal(err)
	}
	prefs := `{"extensions":{"settings":{"` + extensionID + `":{"path":"` + ext + `"}}}}`
	if err := os.WriteFile(filepath.Join(profile, "Preferences"), []byte(prefs), 0o644); err != nil {
		t.Fatal(err)
	}
	found := discoverExtensions([]string{filepath.Join(home, "chrome")})
	if len(found) != 1 || found[0].path != ext {
		t.Fatalf("%+v", found)
	}

	fx := filepath.Join(home, "fx-ext")
	if err := os.Mkdir(fx, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(fx, "manifest.json"), []byte(firefoxManifest()), 0o644); err != nil {
		t.Fatal(err)
	}
	ff := filepath.Join(home, "firefox", "profile")
	if err := os.MkdirAll(ff, 0o755); err != nil {
		t.Fatal(err)
	}
	raw := `{"addons":[{"id":"` + expectedGecko + `","path":"` + fx + `"}]}`
	if err := os.WriteFile(filepath.Join(ff, "extensions.json"), []byte(raw), 0o644); err != nil {
		t.Fatal(err)
	}
	found = discoverExtensions([]string{filepath.Join(home, "firefox")})
	if len(found) != 1 || found[0].path != fx {
		t.Fatalf("%+v", found)
	}
}

func TestRegisterWritesChromeAndFirefoxHosts(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".config"))
	binary := filepath.Join(home, "zh-authenticator-helper")
	if err := registerHosts(binary); err != nil {
		t.Fatal(err)
	}
	chrome, err := os.ReadFile(filepath.Join(home, ".config", "google-chrome", "NativeMessagingHosts", hostName+".json"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(chrome), "chrome-extension://"+extensionID+"/") || strings.Contains(string(chrome), "allowed_extensions") {
		t.Fatalf("chrome host: %s", chrome)
	}
	edge, err := os.ReadFile(filepath.Join(home, ".config", "microsoft-edge", "NativeMessagingHosts", hostName+".json"))
	if err != nil || !strings.Contains(string(edge), extensionID) {
		t.Fatal(err)
	}
	fx, err := os.ReadFile(filepath.Join(home, ".mozilla", "native-messaging-hosts", hostName+".json"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(fx), expectedGecko) || strings.Contains(string(fx), "allowed_origins") {
		t.Fatalf("firefox host: %s", fx)
	}
	if err := unregisterHosts(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(home, ".mozilla", "native-messaging-hosts", hostName+".json")); !os.IsNotExist(err) {
		t.Fatal("host file remained")
	}
}

func TestChromeManifestKeepsWindowsPathWithoutBOM(t *testing.T) {
	exe := `C:\Users\minxi\AppData\Local\bitwarden-authenticator-helper\zh-authenticator-helper.exe`
	body, err := hostManifest(exe, false)
	if err != nil {
		t.Fatal(err)
	}
	body = append(body, '\n')
	if bytes.HasPrefix(body, []byte{0xEF, 0xBB, 0xBF}) || bytes.Contains(body, []byte{0xFF, 0xFE}) {
		t.Fatalf("manifest encoding is not plain UTF-8: %x", body[:4])
	}
	if !bytes.Contains(body, []byte(`C:\\Users\\minxi\\AppData\\Local`)) {
		t.Fatalf("backslashes were not escaped: %s", body)
	}
	if err := validateChromeManifest(body, exe); err != nil {
		t.Fatal(err)
	}
	bom := append([]byte{0xEF, 0xBB, 0xBF}, body...)
	if err := validateChromeManifest(bom, exe); err == nil {
		t.Fatal("UTF-8 BOM was accepted")
	}
	utf16 := []byte{0xFF, 0xFE, '{', 0x00}
	if err := validateChromeManifest(utf16, exe); err == nil {
		t.Fatal("UTF-16 was accepted")
	}
}

func TestCallerOriginAllowsTheExtensionWithOrWithoutSlash(t *testing.T) {
	if !callerAllowed("chrome-extension://" + extensionID + "/") {
		t.Fatal("trailing slash")
	}
	if !callerAllowed("chrome-extension://" + extensionID) {
		t.Fatal("no slash")
	}
	if callerAllowed("chrome-extension://other/") {
		t.Fatal("other extension")
	}
	if !callerAllowed("moz-extension://1234/") {
		t.Fatal("firefox")
	}
}

func TestStatusFrameReportsReady(t *testing.T) {
	home := t.TempDir()
	ext := filepath.Join(home, "ext")
	if err := os.Mkdir(ext, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(ext, "manifest.json"), []byte(chromeManifest("1")), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg := filepath.Join(home, "config.json")
	if err := os.WriteFile(cfg, []byte(`{"extensionPath":"`+ext+`"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("ZH_HELPER_CONFIG", cfg)
	input, writer := io.Pipe()
	var output bytes.Buffer
	done := make(chan error, 1)
	go func() {
		done <- serve(input, &output)
	}()
	if err := writeFrame(writer, map[string]string{"command": "status"}); err != nil {
		t.Fatal(err)
	}
	_ = writer.Close()
	if err := <-done; err != nil && err.Error() != "EOF" {
		t.Fatal(err)
	}
	body, err := readFrame(&output)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(body), `"ready":true`) {
		t.Fatalf("%s", body)
	}
}
