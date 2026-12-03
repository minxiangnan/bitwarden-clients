//go:build windows

package main

import (
	"io"
	"os"
	"syscall"
)

func init() {
	// _setmode wants a C runtime file descriptor, 0 and 1, not a Win32 HANDLE.
	// Go's own File.Write uses WriteFile, but a length byte of 0x0A is still
	// rewritten if anything on the process falls back to the text-mode CRT.
	setBinary(0)
	setBinary(1)
}

func setBinary(fd uintptr) {
	proc := syscall.NewLazyDLL("msvcrt.dll").NewProc("_setmode")
	_, _, _ = proc.Call(fd, 0x8000)
}

// writeRaw sends protocol bytes with WriteFile. os.File.Write on a console
// handle re-encodes the buffer as UTF-16, which turns a 4-byte length into
// something Chrome reads as a huge message.
func writeRaw(w io.Writer, p []byte) error {
	file, ok := w.(*os.File)
	if !ok {
		return writeStream(w, p)
	}
	handle := syscall.Handle(file.Fd())
	for len(p) > 0 {
		n, err := syscall.Write(handle, p)
		if n > 0 {
			p = p[n:]
		}
		if err != nil {
			return err
		}
		if n == 0 {
			return io.ErrShortWrite
		}
	}
	return nil
}

func writeStream(w io.Writer, p []byte) error {
	for len(p) > 0 {
		n, err := w.Write(p)
		if n > 0 {
			p = p[n:]
		}
		if err != nil {
			return err
		}
		if n == 0 {
			return io.ErrShortWrite
		}
	}
	return nil
}
