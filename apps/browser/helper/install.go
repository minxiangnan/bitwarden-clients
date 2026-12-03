package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

type helperConfig struct {
	ExtensionPath string `json:"extensionPath"`
	UserDataDir   string `json:"userDataDir,omitempty"`
}

func configFile() (string, error) {
	if override := os.Getenv("ZH_HELPER_CONFIG"); override != "" {
		return override, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	switch runtime.GOOS {
	case "windows":
		base := os.Getenv("APPDATA")
		if base == "" {
			base = filepath.Join(home, "AppData", "Roaming")
		}
		return filepath.Join(base, "bitwarden-authenticator-helper", "config.json"), nil
	case "darwin":
		return filepath.Join(home, "Library", "Application Support", "bitwarden-authenticator-helper", "config.json"), nil
	default:
		base := os.Getenv("XDG_CONFIG_HOME")
		if base == "" {
			base = filepath.Join(home, ".config")
		}
		return filepath.Join(base, "bitwarden-authenticator-helper", "config.json"), nil
	}
}

func dataDir() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	switch runtime.GOOS {
	case "windows":
		base := os.Getenv("LOCALAPPDATA")
		if base == "" {
			base = filepath.Join(home, "AppData", "Local")
		}
		return filepath.Join(base, "bitwarden-authenticator-helper"), nil
	case "darwin":
		return filepath.Join(home, "Library", "Application Support", "bitwarden-authenticator-helper"), nil
	default:
		return filepath.Join(home, ".local", "share", "bitwarden-authenticator-helper"), nil
	}
}

func readConfigPath() (string, error) {
	file, err := configFile()
	if err != nil {
		return "", err
	}
	body, err := os.ReadFile(file)
	if err != nil {
		return "", err
	}
	var cfg helperConfig
	if json.Unmarshal(body, &cfg) != nil {
		return "", errors.New("bad config")
	}
	return cfg.ExtensionPath, nil
}

func writeConfig(dir, userData string) error {
	file, err := configFile()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return err
	}
	body, err := json.MarshalIndent(helperConfig{ExtensionPath: dir, UserDataDir: userData}, "", "  ")
	if err != nil {
		return err
	}
	temp := file + ".tmp"
	if err := os.WriteFile(temp, append(body, '\n'), 0o600); err != nil {
		return err
	}
	return os.Rename(temp, file)
}

func runInstall(args []string) int {
	fs := flag.NewFlagSet("install", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	explicit := fs.String("path", "", "扩展文件夹")
	userData := fs.String("user-data-dir", "", "浏览器用户数据目录")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	dir, err := chooseExtensionDir(*explicit)
	if err != nil {
		fmt.Fprintln(os.Stderr, "没有找到扩展文件夹。请重新运行安装脚本，并用 --path 选择一次。")
		return 1
	}
	binary, err := installBinary()
	if err != nil {
		fmt.Fprintln(os.Stderr, "安装小助手失败。")
		return 1
	}
	if err := registerHosts(binary); err != nil {
		fmt.Fprintln(os.Stderr, err.Error())
		return 1
	}
	if *userData != "" {
		chrome, err := hostManifest(binary, false)
		if err != nil {
			fmt.Fprintln(os.Stderr, "注册浏览器失败。")
			return 1
		}
		if err := writeHostFile(filepath.Join(*userData, "NativeMessagingHosts"), chrome); err != nil {
			fmt.Fprintln(os.Stderr, "注册浏览器失败。")
			return 1
		}
	}
	if err := writeConfig(dir, *userData); err != nil {
		fmt.Fprintln(os.Stderr, "没能记住扩展文件夹。")
		return 1
	}
	if err := confirmHelper(binary); err != nil {
		fmt.Fprintln(os.Stderr, err.Error())
		return 1
	}
	fmt.Println("本地小助手已安装。已记住扩展文件夹：" + dir)
	return 0
}

func runUninstall() int {
	if file, err := configFile(); err == nil {
		if body, readErr := os.ReadFile(file); readErr == nil {
			var cfg helperConfig
			if json.Unmarshal(body, &cfg) == nil && cfg.UserDataDir != "" {
				_ = os.Remove(filepath.Join(cfg.UserDataDir, "NativeMessagingHosts", hostName+".json"))
			}
		}
	}
	if err := unregisterHosts(); err != nil {
		fmt.Fprintln(os.Stderr, "移除注册信息失败。")
		return 1
	}
	if dir, err := dataDir(); err == nil {
		_ = os.RemoveAll(dir)
	}
	if file, err := configFile(); err == nil {
		_ = os.Remove(file)
	}
	fmt.Println("本地小助手已卸载。")
	return 0
}

func runUpdateCLI(args []string) int {
	fs := flag.NewFlagSet("update", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	version := fs.String("version", "", "版本号")
	browser := fs.String("browser", "chrome", "chrome、edge 或 firefox")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	var final result
	err := performUpdate(*version, *browser, func(res result) error {
		if res.Phase != "" {
			fmt.Fprintln(os.Stderr, res.Phase)
		}
		if res.Updated || !res.OK {
			final = res
		}
		return nil
	})
	if err != nil && final.Code == "" && !final.Updated {
		fmt.Fprintln(os.Stderr, "更新没有完成，已恢复当前版本。")
		return 1
	}
	if final.Updated {
		fmt.Println("已更新到 " + final.Version)
		return 0
	}
	fmt.Fprintln(os.Stderr, "更新没有完成，已恢复当前版本。")
	return 1
}

func chooseExtensionDir(explicit string) (string, error) {
	if explicit != "" {
		abs, err := filepath.Abs(explicit)
		if err != nil {
			return "", err
		}
		if err := assertExtensionDir(abs); err != nil {
			return "", err
		}
		return abs, nil
	}
	found := discoverExtensions(browserRoots())
	if len(found) == 0 {
		fmt.Fprint(os.Stderr, "没有自动找到扩展文件夹。请输入「加载已解压的扩展程序」对应的文件夹路径：\n")
		var typed string
		if _, err := fmt.Fscanln(os.Stdin, &typed); err != nil {
			return "", err
		}
		abs, err := filepath.Abs(strings.TrimSpace(typed))
		if err != nil {
			return "", err
		}
		if err := assertExtensionDir(abs); err != nil {
			return "", err
		}
		return abs, nil
	}
	best := found[0]
	for _, item := range found[1:] {
		if item.mod.After(best.mod) {
			best = item
		}
	}
	return best.path, nil
}

type foundDir struct {
	path string
	mod  time.Time
}

func discoverExtensions(roots []string) []foundDir {
	var found []foundDir
	seen := map[string]bool{}
	for _, root := range roots {
		for _, dir := range pathsInRoot(root) {
			clean := filepath.Clean(dir)
			if seen[clean] {
				continue
			}
			if assertExtensionDir(clean) != nil {
				continue
			}
			seen[clean] = true
			mod := time.Time{}
			if info, err := os.Stat(filepath.Join(clean, "manifest.json")); err == nil {
				mod = info.ModTime()
			}
			found = append(found, foundDir{path: clean, mod: mod})
		}
	}
	return found
}

func pathsInRoot(root string) []string {
	info, err := os.Stat(root)
	if err != nil || !info.IsDir() {
		return nil
	}
	var paths []string
	entries, err := os.ReadDir(root)
	if err != nil {
		return nil
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		base := filepath.Join(root, entry.Name())
		paths = append(paths, pathsFromPreferences(filepath.Join(base, "Preferences"))...)
		paths = append(paths, pathsFromPreferences(filepath.Join(base, "Secure Preferences"))...)
		paths = append(paths, pathsFromFirefox(filepath.Join(base, "extensions.json"))...)
	}
	paths = append(paths, pathsFromFirefox(filepath.Join(root, "extensions.json"))...)
	return paths
}

func pathsFromPreferences(file string) []string {
	body, err := readLimited(file, 64<<20)
	if err != nil {
		return nil
	}
	var root map[string]any
	if json.Unmarshal(body, &root) != nil {
		return nil
	}
	extensions, _ := root["extensions"].(map[string]any)
	settings, _ := extensions["settings"].(map[string]any)
	entry, _ := settings[extensionID].(map[string]any)
	dir, _ := entry["path"].(string)
	if dir == "" {
		return nil
	}
	return []string{dir}
}

func pathsFromFirefox(file string) []string {
	body, err := readLimited(file, 64<<20)
	if err != nil {
		return nil
	}
	var root struct {
		Addons []struct {
			ID   string `json:"id"`
			Path string `json:"path"`
		} `json:"addons"`
	}
	if json.Unmarshal(body, &root) != nil {
		return nil
	}
	var paths []string
	for _, addon := range root.Addons {
		if addon.ID == expectedGecko && addon.Path != "" {
			paths = append(paths, addon.Path)
		}
	}
	return paths
}

func readLimited(file string, limit int64) ([]byte, error) {
	info, err := os.Stat(file)
	if err != nil || info.IsDir() || info.Size() > limit {
		return nil, errors.New("skip")
	}
	return os.ReadFile(file)
}

func browserRoots() []string {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	roots := []string{
		filepath.Join(home, ".config", "google-chrome"),
		filepath.Join(home, ".config", "chromium"),
		filepath.Join(home, ".config", "microsoft-edge"),
		filepath.Join(home, ".var", "app", "com.google.Chrome", "config", "google-chrome"),
		filepath.Join(home, "snap", "chromium", "common", "chromium"),
		filepath.Join(home, "Library", "Application Support", "Google", "Chrome"),
		filepath.Join(home, "Library", "Application Support", "Chromium"),
		filepath.Join(home, "Library", "Application Support", "Microsoft Edge"),
		filepath.Join(home, ".mozilla", "firefox"),
	}
	if runtime.GOOS == "windows" {
		local := os.Getenv("LOCALAPPDATA")
		roaming := os.Getenv("APPDATA")
		roots = append(roots,
			filepath.Join(local, "Google", "Chrome", "User Data"),
			filepath.Join(local, "Microsoft", "Edge", "User Data"),
			filepath.Join(local, "Chromium", "User Data"),
			filepath.Join(roaming, "Mozilla", "Firefox", "Profiles"),
		)
	}
	return roots
}

func installBinary() (string, error) {
	dir, err := dataDir()
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	name := "zh-authenticator-helper"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	dest := filepath.Join(dir, name)
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	exe, err = filepath.EvalSymlinks(exe)
	if err != nil {
		return "", err
	}
	if samePath(exe, dest) {
		return dest, nil
	}
	in, err := os.Open(exe)
	if err != nil {
		return "", err
	}
	defer in.Close()
	temp := dest + ".tmp"
	out, err := os.OpenFile(temp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return "", err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return "", err
	}
	if err := out.Close(); err != nil {
		return "", err
	}
	if err := os.Rename(temp, dest); err != nil {
		return "", err
	}
	if err := sameFileHash(exe, dest); err != nil {
		return "", err
	}
	return dest, nil
}

func samePath(left, right string) bool {
	a, errA := filepath.Abs(left)
	b, errB := filepath.Abs(right)
	return errA == nil && errB == nil && a == b
}

func hostManifest(binary string, firefox bool) ([]byte, error) {
	body := map[string]any{
		"name":        hostName,
		"description": "Bitwarden 验证器版本地小助手",
		"path":        binary,
		"type":        "stdio",
	}
	if firefox {
		body["allowed_extensions"] = []string{expectedGecko}
	} else {
		body["allowed_origins"] = []string{"chrome-extension://" + extensionID + "/"}
	}
	return json.MarshalIndent(body, "", "  ")
}

func registerHosts(binary string) error {
	chrome, err := hostManifest(binary, false)
	if err != nil {
		return err
	}
	firefox, err := hostManifest(binary, true)
	if err != nil {
		return err
	}
	if runtime.GOOS == "windows" {
		return registerWindows(chrome, firefox)
	}
	for _, dir := range chromiumHostDirs() {
		if err := writeHostFile(dir, chrome); err != nil {
			return err
		}
	}
	return writeHostFile(firefoxHostDir(), firefox)
}

func unregisterHosts() error {
	if runtime.GOOS == "windows" {
		return unregisterWindows()
	}
	for _, dir := range chromiumHostDirs() {
		_ = os.Remove(filepath.Join(dir, hostName+".json"))
	}
	_ = os.Remove(filepath.Join(firefoxHostDir(), hostName+".json"))
	return nil
}

func writeHostFile(dir string, body []byte) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	return writeHostBytes(filepath.Join(dir, hostName+".json"), append(body, '\n'))
}

func chromiumHostDirs() []string {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	switch runtime.GOOS {
	case "darwin":
		base := filepath.Join(home, "Library", "Application Support")
		return []string{
			filepath.Join(base, "Google", "Chrome", "NativeMessagingHosts"),
			filepath.Join(base, "Chromium", "NativeMessagingHosts"),
			filepath.Join(base, "Microsoft Edge", "NativeMessagingHosts"),
		}
	default:
		base := filepath.Join(home, ".config")
		return []string{
			filepath.Join(base, "google-chrome", "NativeMessagingHosts"),
			filepath.Join(base, "chromium", "NativeMessagingHosts"),
			filepath.Join(base, "microsoft-edge", "NativeMessagingHosts"),
		}
	}
}

func firefoxHostDir() string {
	home, _ := os.UserHomeDir()
	if runtime.GOOS == "darwin" {
		return filepath.Join(home, "Library", "Application Support", "Mozilla", "NativeMessagingHosts")
	}
	return filepath.Join(home, ".mozilla", "native-messaging-hosts")
}

func registerWindows(chrome, firefox []byte) error {
	dir, err := dataDir()
	if err != nil {
		return err
	}
	chromePath := filepath.Join(dir, hostName+"-chrome.json")
	firefoxPath := filepath.Join(dir, hostName+"-firefox.json")
	chromeBody := append(chrome, '\n')
	exe := mustManifestPath(chromeBody)
	if exe == "" {
		return errors.New("主机清单缺少程序路径。")
	}
	if _, err := os.Stat(exe); err != nil {
		return fmt.Errorf("小助手程序不存在：%s", exe)
	}
	if err := writeHostBytes(chromePath, chromeBody); err != nil {
		return err
	}
	if err := writeHostBytes(firefoxPath, append(firefox, '\n')); err != nil {
		return err
	}
	written, err := os.ReadFile(chromePath)
	if err != nil {
		return err
	}
	if err := validateChromeManifest(written, exe); err != nil {
		return err
	}
	keys := []struct {
		key  string
		path string
	}{
		{`HKCU\Software\Google\Chrome\NativeMessagingHosts\` + hostName, chromePath},
		{`HKCU\Software\Microsoft\Edge\NativeMessagingHosts\` + hostName, chromePath},
		{`HKCU\Software\Chromium\NativeMessagingHosts\` + hostName, chromePath},
		{`HKCU\Software\Mozilla\NativeMessagingHosts\` + hostName, firefoxPath},
	}
	for _, item := range keys {
		if err := setRegistryDefault(item.key, item.path); err != nil {
			return err
		}
	}
	return nil
}

func mustManifestPath(body []byte) string {
	var parsed struct {
		Path string `json:"path"`
	}
	_ = json.Unmarshal(body, &parsed)
	return parsed.Path
}

func setRegistryDefault(key, value string) error {
	sub := strings.TrimPrefix(key, `HKCU\`)
	if sub == key || strings.TrimSpace(sub) == "" {
		return fmt.Errorf("registry key %s is not under HKCU", key)
	}
	script := `$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($env:ZH_REG_KEY); if ($null -eq $k) { exit 2 }; $k.SetValue('', $env:ZH_REG_VALUE, [Microsoft.Win32.RegistryValueKind]::String); $got = [string]$k.GetValue(''); if ($got -ne $env:ZH_REG_VALUE) { exit 3 }`
	cmd := exec.Command("powershell.exe", "-NoProfile", "-Command", script)
	cmd.Env = append(os.Environ(), "ZH_REG_KEY="+sub, "ZH_REG_VALUE="+value)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("注册表 %s 没有写上：%s", key, strings.TrimSpace(string(out)))
	}
	return nil
}

func unregisterWindows() error {
	keys := []string{
		`HKCU\Software\Google\Chrome\NativeMessagingHosts\` + hostName,
		`HKCU\Software\Microsoft\Edge\NativeMessagingHosts\` + hostName,
		`HKCU\Software\Chromium\NativeMessagingHosts\` + hostName,
		`HKCU\Software\Mozilla\NativeMessagingHosts\` + hostName,
	}
	for _, key := range keys {
		_ = exec.Command("reg", "delete", key, "/f").Run()
	}
	return nil
}
