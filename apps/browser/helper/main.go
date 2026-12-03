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

// Chrome and Edge pass the extension origin as the first argument. Firefox
// passes a moz-extension origin. Those launches must speak native messaging,
// not the install commands.
func dispatch(args []string) int {
	if len(args) == 1 && isCallerOrigin(args[0]) {
		if !callerAllowed(args[0]) {
			fmt.Fprintf(os.Stderr, "rejected origin: %s\n", args[0])
			return 1
		}
		return serveStatus()
	}
	if len(args) > 0 {
		switch args[0] {
		case "install":
			return runInstall(args[1:])
		case "uninstall":
			return runUninstall()
		case "update":
			return runUpdateCLI(args[1:])
		default:
			fmt.Fprintln(os.Stderr, "用法：zh-authenticator-helper install | uninstall | update")
			return 2
		}
	}
	return serveStatus()
}

func serveStatus() int {
	if err := serve(os.Stdin, os.Stdout); err != nil && !errors.Is(err, io.EOF) {
		fmt.Fprintln(os.Stderr, err.Error())
		return 1
	}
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
		switch command {
		case "status":
			_ = writeFrame(w, statusResult())
		case "update":
			version, _ := msg["version"].(string)
			browser, _ := msg["browser"].(string)
			_ = performUpdate(version, browser, func(res result) error {
				return writeFrame(w, res)
			})
		default:
			_ = writeFrame(w, result{OK: false, Code: "bad-command"})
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
	if err := binary.Write(w, binary.LittleEndian, uint32(len(body))); err != nil {
		return err
	}
	_, err = w.Write(body)
	return err
}
