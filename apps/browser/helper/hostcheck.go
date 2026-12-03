package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"time"
)

// Chrome rejects a native-host manifest that starts with a UTF-8 BOM or is
// UTF-16. Windows PowerShell's Set-Content and Out-File write those by default.
// The bytes below are written with encoding/json, which is UTF-8 without a BOM.
func writeHostBytes(path string, body []byte) error {
	if bytes.HasPrefix(body, []byte{0xEF, 0xBB, 0xBF}) || bytes.HasPrefix(body, []byte{0xFF, 0xFE}) || bytes.HasPrefix(body, []byte{0xFE, 0xFF}) {
		return errors.New("主机清单不能带 BOM，也不能是 UTF-16。")
	}
	return os.WriteFile(path, body, 0o644)
}

func validateChromeManifest(body []byte, exe string) error {
	if bytes.HasPrefix(body, []byte{0xEF, 0xBB, 0xBF}) {
		return errors.New("主机清单带了 UTF-8 BOM，Chrome 读不了。")
	}
	if bytes.HasPrefix(body, []byte{0xFF, 0xFE}) || bytes.HasPrefix(body, []byte{0xFE, 0xFF}) {
		return errors.New("主机清单是 UTF-16，Chrome 读不了。")
	}
	var parsed struct {
		Name           string   `json:"name"`
		Path           string   `json:"path"`
		Type           string   `json:"type"`
		AllowedOrigins []string `json:"allowed_origins"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return fmt.Errorf("主机清单不是 JSON：%s", err.Error())
	}
	if parsed.Name != hostName {
		return fmt.Errorf("主机清单的 name 是 %s。", parsed.Name)
	}
	if parsed.Type != "stdio" {
		return fmt.Errorf("主机清单的 type 是 %s。", parsed.Type)
	}
	if parsed.Path != exe {
		return fmt.Errorf("主机清单的 path 是 %s。", parsed.Path)
	}
	origin := "chrome-extension://" + extensionID + "/"
	found := false
	for _, item := range parsed.AllowedOrigins {
		if item == origin {
			found = true
		}
	}
	if !found {
		return errors.New("主机清单的 allowed_origins 不对。")
	}
	again, err := json.Marshal(map[string]string{"path": parsed.Path})
	if err != nil {
		return err
	}
	var round struct {
		Path string `json:"path"`
	}
	if err := json.Unmarshal(again, &round); err != nil || round.Path != exe {
		return errors.New("主机清单里的反斜杠转义不对。")
	}
	return nil
}

func sameFileHash(left, right string) error {
	a, err := fileSHA256(left)
	if err != nil {
		return err
	}
	b, err := fileSHA256(right)
	if err != nil {
		return err
	}
	if a != b {
		return errors.New("小助手复制不完整，校验没有通过。")
	}
	return nil
}

func fileSHA256(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	sum := sha256.New()
	if _, err := io.Copy(sum, file); err != nil {
		return "", err
	}
	return fmt.Sprintf("%x", sum.Sum(nil)), nil
}

func confirmHelper(binary string) error {
	if _, err := os.Stat(binary); err != nil {
		return fmt.Errorf("小助手程序不存在：%s", binary)
	}
	cmd := exec.Command(binary, "chrome-extension://"+extensionID+"/", "--parent-window=0")
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("小助手没有启动：%s", err.Error())
	}
	done := make(chan error, 1)
	go func() {
		defer stdin.Close()
		if err := writeFrame(stdin, map[string]string{"command": "status"}); err != nil {
			done <- err
			return
		}
		body, err := readFrame(stdout)
		if err != nil {
			done <- err
			return
		}
		var res result
		if json.Unmarshal(body, &res) != nil || !res.Ready {
			done <- fmt.Errorf("%s", strings.TrimSpace(string(body)))
			return
		}
		done <- nil
	}()
	timer := time.NewTimer(20 * time.Second)
	defer timer.Stop()
	select {
	case err := <-done:
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		if err != nil {
			detail := strings.TrimSpace(stderr.String())
			if detail != "" {
				return fmt.Errorf("和小助手握手失败：%s（%s）", err.Error(), detail)
			}
			return fmt.Errorf("和小助手握手失败：%s", err.Error())
		}
		return nil
	case <-timer.C:
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		return errors.New("和小助手握手超时。")
	}
}
