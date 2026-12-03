package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestShippedPowerShellScriptsHaveUTF8BOM(t *testing.T) {
	dir := callerFile(t)
	matches, err := filepath.Glob(filepath.Join(dir, "*.ps1"))
	if err != nil {
		t.Fatal(err)
	}
	if len(matches) < 2 {
		t.Fatalf("expected the helper scripts, found %v", matches)
	}
	sawInstall := false
	sawUninstall := false
	for _, path := range matches {
		body, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if len(body) < 3 || body[0] != 0xEF || body[1] != 0xBB || body[2] != 0xBF {
			t.Fatalf("%s is not UTF-8 with BOM", path)
		}
		rest := body[3:]
		for i, b := range rest {
			if b >= 0x80 {
				t.Fatalf("%s byte %d is non-ASCII %#x; a GBK decode can swallow the next quote", path, i, b)
			}
		}
		// Code page 936 leaves ASCII unchanged, so the parsed text is the source.
		if strings.Contains(string(rest), "\x82\"") || strings.Contains(string(rest), "。") {
			t.Fatalf("%s still contains a character that can swallow a quote", path)
		}
		text := string(rest)
		if strings.Contains(text, "Set-Content") || strings.Contains(text, "Out-File") {
			t.Fatalf("%s writes the host manifest with a cmdlet that defaults to UTF-16", path)
		}
		name := filepath.Base(path)
		if name == "install-helper.ps1" || name == "diagnose-helper.ps1" {
			if !strings.Contains(text, "New-Object System.Text.UTF8Encoding $false") {
				t.Fatalf("%s does not read UTF-8 without a BOM", path)
			}
		}
		if name == "install-helper.ps1" && !strings.Contains(text, "[System.IO.File]::WriteAllText") {
			t.Fatal("install script does not write the host manifest as UTF-8 without a BOM")
		}
		if name == "install-helper.ps1" {
			sawInstall = true
			if !strings.Contains(string(rest), "0x5C0F,0x52A9,0x624B,0x6821,0x9A8C,0x6CA1,0x6709,0x901A,0x8FC7,0x3002") {
				t.Fatal("install script lost the checksum failure message")
			}
			if !strings.Contains(string(rest), `@("install") + @($args)`) {
				t.Fatal("install script does not forward every argument")
			}
		}
		if name == "uninstall-helper.ps1" {
			sawUninstall = true
			if !strings.Contains(string(rest), "0x6CA1,0x6709,0x627E,0x5230,0x5DF2,0x5B89,0x88C5,0x7684,0x5C0F,0x52A9,0x624B,0x3002") {
				t.Fatal("uninstall script lost its failure message")
			}
		}
	}
	if !sawInstall || !sawUninstall {
		t.Fatal("install-helper.ps1 or uninstall-helper.ps1 was not checked")
	}
}

func TestShellHelpersParseAsBytes(t *testing.T) {
	dir := callerFile(t)
	for _, name := range []string{"install-helper.sh", "uninstall-helper.sh"} {
		cmd := exec.Command("sh", "-n", filepath.Join(dir, name))
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%s: %v %s", name, err, out)
		}
	}
}

func callerFile(t *testing.T) string {
	t.Helper()
	// Tests run with the helper directory as the working directory.
	wd, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	return wd
}
