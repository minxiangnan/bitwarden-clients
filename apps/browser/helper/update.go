package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const (
	releaseHost = "github.com"
	releaseRepo = "minxiangnan/bitwarden-clients"
	maxZipBytes = 80 << 20
	maxUnpacked = 200 << 20
	maxZipFiles = 5000
)

var versionPattern = regexp.MustCompile(`^\d+\.\d+\.\d+$`)

var allowedAssetHosts = map[string]bool{
	"github.com":                            true,
	"release-assets.githubusercontent.com":  true,
	"objects.githubusercontent.com":         true,
	"github-releases.githubusercontent.com": true,
}

// afterBackupForTest runs after the live folder is moved aside. Production
// leaves it nil. A test uses it to drop the new folder and prove rollback.
var afterBackupForTest func()

type result struct {
	OK         bool   `json:"ok"`
	Ready      bool   `json:"ready,omitempty"`
	Phase      string `json:"phase,omitempty"`
	Updated    bool   `json:"updated,omitempty"`
	Version    string `json:"version,omitempty"`
	Code       string `json:"code,omitempty"`
	RolledBack bool   `json:"rolledBack,omitempty"`
}

func allowedDownloadURL(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme != "https" || parsed.Host != releaseHost {
		return errors.New("refused url")
	}
	prefix := "/" + releaseRepo + "/releases/download/v-zh-authenticator-"
	if !strings.HasPrefix(parsed.EscapedPath(), prefix) && !strings.HasPrefix(parsed.Path, prefix) {
		return errors.New("refused url")
	}
	return nil
}

func assetURL(version, name string) (string, error) {
	if !versionPattern.MatchString(version) || name == "" || strings.Contains(name, "/") || strings.Contains(name, "..") {
		return "", errors.New("bad asset")
	}
	raw := "https://" + releaseHost + "/" + releaseRepo + "/releases/download/v-zh-authenticator-" + version + "/" + name
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme != "https" || parsed.Host != releaseHost {
		return "", errors.New("bad asset url")
	}
	return parsed.String(), nil
}

func zipName(version, browser string) (string, error) {
	switch browser {
	case "chrome", "edge", "firefox":
	default:
		return "", errors.New("bad browser")
	}
	if !versionPattern.MatchString(version) {
		return "", errors.New("bad version")
	}
	return "bitwarden-authenticator-" + version + "-" + browser + ".zip", nil
}

func statusResult() result {
	path, code := configuredExtensionDir()
	if code != "" || path == "" {
		return result{OK: false, Code: "missing-path"}
	}
	return result{OK: true, Ready: true}
}

func performUpdate(version, browser string, send func(result) error) error {
	name, err := zipName(version, browser)
	if err != nil {
		return send(result{OK: false, Code: "bad-version"})
	}
	dest, code := configuredExtensionDir()
	if code != "" {
		return send(result{OK: false, Code: code})
	}
	if err := send(result{OK: true, Phase: "downloading"}); err != nil {
		return err
	}
	sumsURL, err := assetURL(version, "SHA256SUMS")
	if err != nil {
		return send(result{OK: false, Code: "download"})
	}
	zipURL, err := assetURL(version, name)
	if err != nil {
		return send(result{OK: false, Code: "download"})
	}
	sums, err := downloadAsset(sumsURL)
	if err != nil {
		return send(result{OK: false, Code: "download"})
	}
	payload, err := downloadAsset(zipURL)
	if err != nil {
		return send(result{OK: false, Code: "download"})
	}
	if err := send(result{OK: true, Phase: "verifying"}); err != nil {
		return err
	}
	if err := verifySum(sums, name, payload); err != nil {
		return send(result{OK: false, Code: "checksum"})
	}
	if err := send(result{OK: true, Phase: "applying"}); err != nil {
		return err
	}
	if err := applyZip(dest, payload); err != nil {
		rolled := errors.Is(err, errRolledBack) || errors.Is(err, errManifest)
		code := "failed"
		if errors.Is(err, errRolledBack) {
			code = "rolled-back"
		}
		if errors.Is(err, errManifest) || errors.Is(err, errZip) {
			code = "manifest"
			rolled = true
		}
		return send(result{OK: false, Code: code, RolledBack: rolled})
	}
	// The extension that started this update can reload before its storage
	// write lands. The new build reads this file and announces the version.
	writeAppliedMarker(dest, version)
	return send(result{OK: true, Updated: true, Version: version})
}

func downloadAsset(raw string) ([]byte, error) {
	if err := allowedDownloadURL(raw); err != nil {
		return nil, err
	}
	client := &http.Client{
		Timeout: 2 * time.Minute,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return errors.New("too many redirects")
			}
			if req.URL.Scheme != "https" || !allowedAssetHosts[req.URL.Host] {
				return errors.New("refused redirect")
			}
			return nil
		},
	}
	req, err := http.NewRequest(http.MethodGet, raw, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "zh-authenticator-helper")
	req.Header.Set("Accept", "application/octet-stream")
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("status %d", res.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, maxZipBytes+1))
	if err != nil {
		return nil, err
	}
	if len(body) == 0 || len(body) > maxZipBytes {
		return nil, errors.New("unexpected size")
	}
	return body, nil
}

func verifySum(sums []byte, name string, payload []byte) error {
	sum := sha256.Sum256(payload)
	got := hex.EncodeToString(sum[:])
	for _, line := range strings.Split(string(sums), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) != 2 {
			continue
		}
		file := strings.TrimPrefix(fields[1], "*")
		if file != name {
			continue
		}
		want := strings.ToLower(fields[0])
		if len(want) != len(got) || subtle.ConstantTimeCompare([]byte(want), []byte(got)) != 1 {
			return errChecksum
		}
		return nil
	}
	return errChecksum
}

var (
	errChecksum   = errors.New("checksum")
	errManifest   = errors.New("manifest")
	errZip        = errors.New("zip")
	errRolledBack = errors.New("rolled back")
)

func applyZip(dest string, payload []byte) error {
	if err := lockDir(dest); err != nil {
		return err
	}
	defer os.Remove(dest + ".updating")

	staging := dest + ".new"
	if err := os.RemoveAll(staging); err != nil {
		return err
	}
	defer os.RemoveAll(staging)
	if err := extractZip(staging, payload); err != nil {
		return err
	}
	current, err := readManifest(filepath.Join(dest, "manifest.json"))
	if err != nil {
		return errManifest
	}
	next, err := readManifest(filepath.Join(staging, "manifest.json"))
	if err != nil || !sameIdentity(current, next) {
		return errManifest
	}
	return swapIntoPlace(dest, staging)
}

func writeAppliedMarker(dest, version string) {
	if !versionPattern.MatchString(version) {
		return
	}
	_ = os.WriteFile(filepath.Join(dest, "zh-applied.json"), []byte(`{"version":"`+version+`"}`+"\n"), 0o644)
}

func lockDir(dest string) error {
	lock := dest + ".updating"
	if info, err := os.Stat(lock); err == nil && time.Since(info.ModTime()) > 10*time.Minute {
		_ = os.Remove(lock)
	}
	file, err := os.OpenFile(lock, os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return err
	}
	return file.Close()
}

func extractZip(root string, payload []byte) error {
	reader, err := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	if err != nil {
		return errZip
	}
	if len(reader.File) == 0 || len(reader.File) > maxZipFiles {
		return errZip
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return err
	}
	var unpacked int64
	sawManifest := false
	for _, file := range reader.File {
		if file.FileInfo().Mode()&os.ModeSymlink != 0 {
			return errZip
		}
		dest, err := safeZipPath(root, file.Name)
		if err != nil {
			return err
		}
		if file.FileInfo().IsDir() {
			if err := os.MkdirAll(dest, 0o755); err != nil {
				return err
			}
			continue
		}
		unpacked += int64(file.UncompressedSize64)
		if unpacked > maxUnpacked {
			return errZip
		}
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return err
		}
		if err := writeZipFile(dest, file); err != nil {
			return err
		}
		if strings.TrimPrefix(path.Clean("/"+file.Name), "/") == "manifest.json" {
			sawManifest = true
		}
	}
	if !sawManifest {
		return errZip
	}
	return nil
}

func writeZipFile(dest string, file *zip.File) error {
	in, err := file.Open()
	if err != nil {
		return errZip
	}
	defer in.Close()
	out, err := os.OpenFile(dest, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	defer out.Close()
	_, err = io.Copy(out, io.LimitReader(in, maxUnpacked))
	return err
}

func safeZipPath(root, name string) (string, error) {
	if name == "" || strings.Contains(name, "\x00") || strings.ContainsAny(name, "\\:") {
		return "", errZip
	}
	for _, part := range strings.Split(name, "/") {
		if part == ".." {
			return "", errZip
		}
	}
	clean := path.Clean("/" + name)
	if clean == "/" || strings.HasPrefix(clean, "/..") {
		return "", errZip
	}
	rel := strings.TrimPrefix(clean, "/")
	dest := filepath.Join(root, filepath.FromSlash(rel))
	back, err := filepath.Rel(root, dest)
	if err != nil || back == ".." || strings.HasPrefix(back, ".."+string(filepath.Separator)) {
		return "", errZip
	}
	return dest, nil
}

func swapIntoPlace(dest, staging string) error {
	backup := dest + ".bak"
	if err := os.RemoveAll(backup); err != nil {
		return err
	}
	if err := os.Rename(dest, backup); err != nil {
		return replaceByCopy(dest, staging, backup)
	}
	if afterBackupForTest != nil {
		afterBackupForTest()
	} else if os.Getenv("ZH_HELPER_TEST_DROP_STAGING") == "1" {
		_ = os.RemoveAll(staging)
	}
	if err := os.Rename(staging, dest); err != nil {
		if backErr := os.Rename(backup, dest); backErr != nil {
			return fmt.Errorf("replace failed and rollback failed: %w", err)
		}
		return errRolledBack
	}
	return nil
}

// replaceByCopy is the fallback when the live folder cannot be renamed, which
// Windows does while the browser still has files open. The old tree is copied
// aside first and copied back if the new tree cannot be written.
func replaceByCopy(dest, staging, backup string) error {
	if err := copyTree(dest, backup); err != nil {
		return err
	}
	if err := removeChildren(dest); err != nil {
		return restoreCopy(backup, dest, err)
	}
	if err := copyTree(staging, dest); err != nil {
		return restoreCopy(backup, dest, err)
	}
	return nil
}

func restoreCopy(backup, dest string, cause error) error {
	_ = removeChildren(dest)
	if err := copyTree(backup, dest); err != nil {
		return fmt.Errorf("copy failed and rollback failed: %w", cause)
	}
	return errRolledBack
}

func removeChildren(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if err := os.RemoveAll(filepath.Join(dir, entry.Name())); err != nil {
			return err
		}
	}
	return nil
}

func copyTree(src, dest string) error {
	info, err := os.Stat(src)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dest, info.Mode().Perm()|0o755); err != nil {
		return err
	}
	return filepath.Walk(src, func(path string, entry os.FileInfo, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		if rel == "." {
			return nil
		}
		target := filepath.Join(dest, rel)
		if entry.Mode()&os.ModeSymlink != 0 {
			return errZip
		}
		if entry.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		return copyFile(path, target)
	})
}

func copyFile(src, dest string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return err
	}
	out, err := os.OpenFile(dest, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	defer out.Close()
	_, err = io.Copy(out, in)
	return err
}

func configuredExtensionDir() (string, string) {
	path, err := readConfigPath()
	if err != nil || strings.TrimSpace(path) == "" {
		return "", "missing-path"
	}
	if err := assertExtensionDir(path); err != nil {
		return "", "missing-path"
	}
	return path, ""
}

func assertExtensionDir(dir string) error {
	if !filepath.IsAbs(dir) {
		return errManifest
	}
	clean := filepath.Clean(dir)
	if clean == string(filepath.Separator) {
		return errManifest
	}
	home, err := os.UserHomeDir()
	if err == nil && clean == filepath.Clean(home) {
		return errManifest
	}
	info, err := os.Stat(clean)
	if err != nil || !info.IsDir() {
		return errManifest
	}
	file, err := readManifest(filepath.Join(clean, "manifest.json"))
	if err != nil || !acceptableCurrent(file) {
		return errManifest
	}
	return nil
}
