package main

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"time"
)

// helperLog is the only place the native host records what it did.
// Chrome treats any extra byte on stdout as a broken message, so this
// file is appended and stdout is left to the framed protocol.
func logLine(msg string) {
	path, err := helperLogPath()
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer file.Close()
	stamp := time.Now().Format("2006-01-02 15:04:05")
	_, _ = fmt.Fprintf(file, "%s %s\n", stamp, msg)
}

func helperLogPath() (string, error) {
	if override := os.Getenv("ZH_HELPER_LOG"); override != "" {
		return override, nil
	}
	base := os.Getenv("LOCALAPPDATA")
	if base == "" && runtime.GOOS == "windows" {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		base = filepath.Join(home, "AppData", "Local")
	}
	if base == "" {
		return "", os.ErrNotExist
	}
	return filepath.Join(base, "zh-authenticator", "helper.log"), nil
}
