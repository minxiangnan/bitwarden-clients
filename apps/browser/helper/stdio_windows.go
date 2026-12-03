//go:build windows

package main

import "syscall"

func init() {
	setBinary(syscall.Stdin)
	setBinary(syscall.Stdout)
}

func setBinary(fd syscall.Handle) {
	proc := syscall.NewLazyDLL("msvcrt.dll").NewProc("_setmode")
	_, _, _ = proc.Call(uintptr(fd), 0x8000)
}
