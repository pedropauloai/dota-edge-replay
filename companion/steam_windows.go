package main

import (
	"syscall"
	"unsafe"
)

func init() {
	steamFromRegistry = func() string {
		return registryString(syscall.HKEY_CURRENT_USER, `Software\Valve\Steam`, "SteamPath")
	}
}

// registryString reads one text value from the Windows registry; empty when it is missing.
func registryString(root syscall.Handle, path, name string) string {
	subkey, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return ""
	}
	value, err := syscall.UTF16PtrFromString(name)
	if err != nil {
		return ""
	}
	var key syscall.Handle
	if syscall.RegOpenKeyEx(root, subkey, 0, syscall.KEY_READ, &key) != nil {
		return ""
	}
	defer syscall.RegCloseKey(key)
	var kind uint32
	buf := make([]uint16, 1024)
	size := uint32(len(buf) * 2)
	if syscall.RegQueryValueEx(key, value, nil, &kind, (*byte)(unsafe.Pointer(&buf[0])), &size) != nil || kind != syscall.REG_SZ {
		return ""
	}
	return syscall.UTF16ToString(buf[:size/2])
}
