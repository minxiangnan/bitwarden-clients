package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func chromeManifest(extra string) string {
	body := map[string]any{
		"name": productName,
		"key":  expectedKey,
	}
	if extra != "" {
		body["version"] = extra
	}
	raw, _ := json.Marshal(body)
	return string(raw)
}

func firefoxManifest() string {
	raw, _ := json.Marshal(map[string]any{
		"name": productName,
		"browser_specific_settings": map[string]any{
			"gecko": map[string]string{"id": expectedGecko},
		},
	})
	return string(raw)
}

func zipWith(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, body := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(body)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestAssetURLStaysOnThisRepo(t *testing.T) {
	got, err := assetURL("1.3.31", "bitwarden-authenticator-1.3.31-chrome.zip")
	if err != nil {
		t.Fatal(err)
	}
	want := "https://github.com/minxiangnan/bitwarden-clients/releases/download/v-zh-authenticator-1.3.31/bitwarden-authenticator-1.3.31-chrome.zip"
	if got != want {
		t.Fatal(got)
	}
	for _, version := range []string{"1.3.31/../../evil", "../1.2.0", "1.3", "1.3.31-beta"} {
		if _, err := assetURL(version, "SHA256SUMS"); err == nil {
			t.Fatalf("accepted %s", version)
		}
	}
	if _, err := zipName("1.3.31", "opera"); err == nil {
		t.Fatal("accepted opera")
	}
	if err := allowedDownloadURL("https://example.test/minxiangnan/bitwarden-clients/releases/download/v-zh-authenticator-1.3.31/SHA256SUMS"); err == nil {
		t.Fatal("accepted other host")
	}
	if err := allowedDownloadURL("http://github.com/minxiangnan/bitwarden-clients/releases/download/v-zh-authenticator-1.3.31/SHA256SUMS"); err == nil {
		t.Fatal("accepted http")
	}
}

func TestChecksum(t *testing.T) {
	payload := []byte("zip-bytes")
	sum := sha256.Sum256(payload)
	line := hex.EncodeToString(sum[:]) + "  bitwarden-authenticator-1.3.31-chrome.zip\n"
	if err := verifySum([]byte(line), "bitwarden-authenticator-1.3.31-chrome.zip", payload); err != nil {
		t.Fatal(err)
	}
	if err := verifySum([]byte(line), "bitwarden-authenticator-1.3.31-chrome.zip", []byte("other")); err == nil {
		t.Fatal("accepted a different file")
	}
	star := hex.EncodeToString(sum[:]) + " *bitwarden-authenticator-1.3.31-chrome.zip\n"
	if err := verifySum([]byte(star), "bitwarden-authenticator-1.3.31-chrome.zip", payload); err != nil {
		t.Fatal(err)
	}
}

func TestZipSlipAndSymlinkAreRejected(t *testing.T) {
	root := t.TempDir()
	if err := extractZip(filepath.Join(root, "out"), zipWith(t, map[string]string{"../secret": "no"})); err == nil {
		t.Fatal("accepted a parent path")
	}
	if _, err := os.Stat(filepath.Join(root, "secret")); !os.IsNotExist(err) {
		t.Fatal("wrote outside the folder")
	}

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	header := &zip.FileHeader{Name: "manifest.json"}
	header.SetMode(os.ModeSymlink | 0o777)
	w, err := zw.CreateHeader(header)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write([]byte("/tmp/evil")); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := extractZip(filepath.Join(root, "link"), buf.Bytes()); err == nil {
		t.Fatal("accepted a symlink")
	}
}

func TestAppliedMarkerIsAVersionFile(t *testing.T) {
	dest := t.TempDir()
	writeAppliedMarker(dest, "1.3.32")
	body, err := os.ReadFile(filepath.Join(dest, "zh-applied.json"))
	if err != nil || string(body) != "{\"version\":\"1.3.32\"}\n" {
		t.Fatalf("marker: %v %s", err, body)
	}
	writeAppliedMarker(dest, "../evil")
	body, err = os.ReadFile(filepath.Join(dest, "zh-applied.json"))
	if err != nil || string(body) != "{\"version\":\"1.3.32\"}\n" {
		t.Fatal("a bad version rewrote the marker")
	}
}

func TestApplyKeepsTheExtensionID(t *testing.T) {
	parent := t.TempDir()
	dest := filepath.Join(parent, "ext")
	if err := os.Mkdir(dest, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dest, "manifest.json"), []byte(chromeManifest("old")), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dest, "keep.txt"), []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	payload := zipWith(t, map[string]string{
		"manifest.json": chromeManifest("new"),
		"popup.js":      "new",
	})
	if err := applyZip(dest, payload); err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(filepath.Join(dest, "popup.js"))
	if err != nil || string(body) != "new" {
		t.Fatalf("new file missing: %v %s", err, body)
	}
	next, err := readManifest(filepath.Join(dest, "manifest.json"))
	if err != nil || next.Key != expectedKey {
		t.Fatal("key changed")
	}
	old, err := os.ReadFile(filepath.Join(dest+".bak", "keep.txt"))
	if err != nil || string(old) != "old" {
		t.Fatal("backup missing")
	}
	info, err := os.Stat(filepath.Join(dest, "popup.js"))
	if err != nil || info.Mode().Perm()&0o111 != 0 {
		t.Fatal("extracted file is executable")
	}
}

func TestWrongKeyDoesNotTouchTheFolder(t *testing.T) {
	parent := t.TempDir()
	dest := filepath.Join(parent, "ext")
	if err := os.Mkdir(dest, 0o755); err != nil {
		t.Fatal(err)
	}
	original := chromeManifest("old")
	if err := os.WriteFile(filepath.Join(dest, "manifest.json"), []byte(original), 0o644); err != nil {
		t.Fatal(err)
	}
	other := map[string]any{"name": productName, "key": expectedKey + "nope"}
	raw, _ := json.Marshal(other)
	err := applyZip(dest, zipWith(t, map[string]string{"manifest.json": string(raw)}))
	if err == nil {
		t.Fatal("accepted a different key")
	}
	body, readErr := os.ReadFile(filepath.Join(dest, "manifest.json"))
	if readErr != nil || string(body) != original {
		t.Fatalf("folder changed: %s", body)
	}
}

func TestSwapRollsBackWhenTheNewFolderDisappears(t *testing.T) {
	parent := t.TempDir()
	dest := filepath.Join(parent, "ext")
	if err := os.Mkdir(dest, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dest, "manifest.json"), []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	staging := filepath.Join(parent, "ext.new")
	if err := os.Mkdir(staging, 0o755); err != nil {
		t.Fatal(err)
	}
	afterBackupForTest = func() { _ = os.RemoveAll(staging) }
	t.Cleanup(func() { afterBackupForTest = nil })
	if err := swapIntoPlace(dest, staging); err == nil {
		t.Fatal("expected rollback")
	}
	body, err := os.ReadFile(filepath.Join(dest, "manifest.json"))
	if err != nil || string(body) != "old" {
		t.Fatalf("not restored: %v %s", err, body)
	}
	if _, err := os.Stat(dest + ".bak"); !os.IsNotExist(err) {
		t.Fatal("backup was left behind")
	}
}

func TestDropStagingEnvRollsBack(t *testing.T) {
	t.Setenv("ZH_HELPER_TEST_DROP_STAGING", "1")
	parent := t.TempDir()
	dest := filepath.Join(parent, "ext")
	staging := filepath.Join(parent, "ext.new")
	if err := os.Mkdir(dest, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dest, "manifest.json"), []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(staging, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(staging, "manifest.json"), []byte("new"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := swapIntoPlace(dest, staging); err == nil {
		t.Fatal("expected rollback")
	}
	body, err := os.ReadFile(filepath.Join(dest, "manifest.json"))
	if err != nil || string(body) != "old" {
		t.Fatalf("not restored: %v %s", err, body)
	}
}

func TestCopyFallbackRollsBack(t *testing.T) {
	parent := t.TempDir()
	dest := filepath.Join(parent, "ext")
	staging := filepath.Join(parent, "new")
	backup := dest + ".bak"
	if err := os.Mkdir(dest, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dest, "manifest.json"), []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(staging, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(staging, "manifest.json"), []byte("new"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("/tmp", filepath.Join(staging, "link")); err != nil {
		t.Fatal(err)
	}
	if err := replaceByCopy(dest, staging, backup); err == nil {
		t.Fatal("expected the symlink to stop the copy")
	}
	body, readErr := os.ReadFile(filepath.Join(dest, "manifest.json"))
	if readErr != nil || string(body) != "old" {
		t.Fatalf("not restored: %v %s", readErr, body)
	}
}

func TestFirefoxIdentity(t *testing.T) {
	current, err := readManifestBytes([]byte(firefoxManifest()))
	if err != nil || !acceptableCurrent(current) {
		t.Fatal("firefox manifest rejected")
	}
	chrome, err := readManifestBytes([]byte(chromeManifest("1")))
	if err != nil || sameIdentity(current, chrome) {
		t.Fatal("firefox folder would accept a chrome zip")
	}
}

func readManifestBytes(body []byte) (manifestFile, error) {
	var parsed manifestFile
	err := json.Unmarshal(body, &parsed)
	return parsed, err
}

func TestCallerOrigin(t *testing.T) {
	allowed := "chrome-extension://" + extensionID + "/"
	if !callerAllowed(allowed) {
		t.Fatal("own extension was refused")
	}
	if callerAllowed("chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/") {
		t.Fatal("another extension was accepted")
	}
	if !callerAllowed("moz-extension://1234abcd-1234-1234-1234-123456789abc/") {
		t.Fatal("firefox origin was refused")
	}
	if callerAllowed("moz-extension://not-a-directory") {
		t.Fatal("bare firefox string was accepted")
	}
	if isCallerOrigin("install") {
		t.Fatal("install looked like an origin")
	}
}

func TestMessageFraming(t *testing.T) {
	var buf bytes.Buffer
	if err := writeFrame(&buf, result{OK: true, Ready: true}); err != nil {
		t.Fatal(err)
	}
	body, err := readFrame(&buf)
	if err != nil {
		t.Fatal(err)
	}
	var got result
	if err := json.Unmarshal(body, &got); err != nil || !got.OK || !got.Ready {
		t.Fatalf("%s", body)
	}
}
