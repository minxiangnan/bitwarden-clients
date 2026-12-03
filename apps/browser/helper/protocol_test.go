package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestChromeParentWindowStillSpeaksNativeMessaging(t *testing.T) {
	origin := "chrome-extension://" + extensionID + "/"
	serve, code := classifyArgs([]string{origin, "--parent-window=0"})
	if !serve || code != 0 {
		t.Fatalf("parent-window launch serve=%v code=%d", serve, code)
	}
	serve, code = classifyArgs([]string{origin, "--parent-window=0", "--reconnect-command=abc"})
	if !serve || code != 0 {
		t.Fatalf("reconnect launch serve=%v code=%d", serve, code)
	}
	serve, code = classifyArgs([]string{"chrome-extension://other/", "--parent-window=0"})
	if serve || code != 1 {
		t.Fatalf("foreign origin serve=%v code=%d", serve, code)
	}
	serve, code = classifyArgs([]string{"install", "--path", "C:\\ext"})
	if serve || code != 0 {
		t.Fatalf("install serve=%v code=%d", serve, code)
	}
	serve, code = classifyArgs(nil)
	if !serve || code != 0 {
		t.Fatalf("no-arg serve=%v code=%d", serve, code)
	}
}

func TestLengthPrefixIsLittleEndianWithoutCarriageReturn(t *testing.T) {
	var buf bytes.Buffer
	if err := writeFrame(&buf, map[string]bool{"z": true}); err != nil {
		t.Fatal(err)
	}
	raw := buf.Bytes()
	if bytes.Contains(raw, []byte{'\r'}) {
		t.Fatalf("frame contains CR: %x", raw)
	}
	if len(raw) < 4 || raw[0] != 10 || raw[1] != 0 || raw[2] != 0 || raw[3] != 0 {
		t.Fatalf("length prefix = %x, want 0a 00 00 00", raw)
	}
	got, err := readFrame(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != `{"z":true}` {
		t.Fatalf("body = %s", got)
	}
}

func TestLogLineAppendsToTheHelperLog(t *testing.T) {
	path := filepath.Join(t.TempDir(), "helper.log")
	t.Setenv("ZH_HELPER_LOG", path)
	logLine("native start chrome-extension://id/ --parent-window=0")
	logLine("command status")
	body, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	text := string(body)
	if !strings.Contains(text, "--parent-window=0") || !strings.Contains(text, "command status") {
		t.Fatalf("log = %s", text)
	}
	if strings.Contains(text, "\r\n") && !strings.Contains(text, "\n") {
		t.Fatal("log should be a text file the diagnostic can read")
	}
}
