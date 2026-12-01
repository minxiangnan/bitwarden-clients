package main

import (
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
