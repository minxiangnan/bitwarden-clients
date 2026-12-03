// Command zh-authenticator-helper is the local update helper for the unpacked
// Bitwarden authenticator extension. With no arguments it speaks Chrome's
// native-messaging protocol on stdin/stdout. It only accepts the fixed
// extension id, only downloads this repository's GitHub releases, checks
// SHA256SUMS, and writes the recorded extension folder. It never runs the
// downloaded files.
package main

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
)

const hostName = "com.minxiangnan.zhauthenticator"

const maxMessage = 1 << 20

func main() {
	os.Exit(dispatch(os.Args[1:]))
}

// Chrome and Edge pass the extension origin as the first argument. Current
// Windows Chrome then adds --parent-window=<hwnd>, and may add more switches
// after that. Those launches must speak native messaging. Treating the extra
// argument as an unknown install command makes the process exit before it
// reads stdin, and Chrome reports a communication error.
func dispatch(args []string) int {
	serve, code := classifyArgs(args)
	if code != 0 {
		return code
	}
	if !serve {
		switch args[0] {
		case "install":
			return runInstall(args[1:])
		case "uninstall":
			return runUninstall()
		case "update":
			return runUpdateCLI(args[1:])
		}
	}
	return serveStatus()
}

func classifyArgs(args []string) (bool, int) {
	if len(args) >= 1 && isCallerOrigin(args[0]) {
		if !callerAllowed(args[0]) {
			logLine("rejected origin " + args[0])
			fmt.Fprintf(os.Stderr, "rejected origin: %s\n", args[0])
			return false, 1
		}
		return true, 0
	}
	if len(args) == 0 {
		return true, 0
	}
	switch args[0] {
	case "install", "uninstall", "update":
		return false, 0
	default:
		fmt.Fprintln(os.Stderr, "用法：zh-authenticator-helper install | uninstall | update")
		return false, 2
	}
}

func serveStatus() int {
	logLine("native start " + strings.Join(os.Args[1:], " "))
	if err := serve(os.Stdin, os.Stdout); err != nil && !errors.Is(err, io.EOF) {
		logLine("native stop " + err.Error())
		return 1
	}
	logLine("native stop eof")
	return 0
}

func isCallerOrigin(arg string) bool {
	return strings.HasPrefix(arg, "chrome-extension://") || strings.HasPrefix(arg, "moz-extension://")
}

func callerAllowed(origin string) bool {
	origin = strings.Trim(origin, `"'`)
	trimmed := strings.TrimRight(origin, "/")
	if strings.EqualFold(trimmed, "chrome-extension://"+extensionID) {
		return true
	}
	return strings.HasPrefix(origin, "moz-extension://") && strings.HasSuffix(origin, "/")
}

func serve(r io.Reader, w io.Writer) error {
	for {
		body, err := readFrame(r)
		if err != nil {
			return err
		}
		var msg map[string]any
		if json.Unmarshal(body, &msg) != nil {
			_ = writeFrame(w, result{OK: false, Code: "bad-command"})
			continue
		}
		command, _ := msg["command"].(string)
		logLine("command " + command)
		switch command {
		case "status":
			if err := writeFrame(w, statusResult()); err != nil {
				logLine("write " + err.Error())
				return err
			}
		case "update":
			version, _ := msg["version"].(string)
			browser, _ := msg["browser"].(string)
			_ = performUpdate(version, browser, func(res result) error {
				return writeFrame(w, res)
			})
		default:
			if err := writeFrame(w, result{OK: false, Code: "bad-command"}); err != nil {
				logLine("write " + err.Error())
				return err
			}
		}
	}
}

func readFrame(r io.Reader) ([]byte, error) {
	var n uint32
	if err := binary.Read(r, binary.LittleEndian, &n); err != nil {
		return nil, err
	}
	if n == 0 || n > maxMessage {
		return nil, errors.New("bad message length")
	}
	body := make([]byte, n)
	_, err := io.ReadFull(r, body)
	return body, err
}

func writeFrame(w io.Writer, value any) error {
	body, err := json.Marshal(value)
	if err != nil {
		return err
	}
	if len(body) > maxMessage {
		return errors.New("message too large")
	}
	var prefix [4]byte
	binary.LittleEndian.PutUint32(prefix[:], uint32(len(body)))
	if err := writeRaw(w, prefix[:]); err != nil {
		return err
	}
	return writeRaw(w, body)
}
