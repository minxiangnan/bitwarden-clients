package main

import (
	"encoding/json"
	"os"
	"strings"
)

const productName = "Bitwarden 验证器版"

// expectedKey is the Chrome/Edge public key baked into the production build.
// The unpacked extension id stays pchdkkpmcahbbojjppmjjcfnnpdlajak only while
// this key is unchanged.
const expectedKey = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA53lc6gcVaKodZMfTQK65+GulHP914l6/1NgTtpEaJ40DRQN0OdcjstLNORKPe/OcAPCdpq03mLZs8A79AYbcpUht9NRtX4hHLXvM23uZ1LNXbiXAPGE6Cu6yCspbXYgD+NTCjeY2MZIG9XZHHDjIHTH0gGf3cF0hvYOvudsyAqb0qO8y9MvZ2v2bK3ms525TiwmDHHnwthC5D0JI1CY2NBp8WkKFOt4I2mNfx1geHNOKpRs/swusna9qEmIGsJGXS42m9kr71LvyMmpI4ouyYJjI/mbCG933c5vHKGpEmrkScC7S8xFVGbb+0ezQhaY+pBjH0T4y2DrS3ftbDd52swIDAQAB"

const expectedGecko = "{c3a91f20-7e4b-4d88-9a16-5e8b2d0c6f41}"

const extensionID = "pchdkkpmcahbbojjppmjjcfnnpdlajak"

type manifestFile struct {
	Name     string `json:"name"`
	Key      string `json:"key"`
	Specific struct {
		Gecko struct {
			ID string `json:"id"`
		} `json:"gecko"`
	} `json:"browser_specific_settings"`
}

func readManifest(path string) (manifestFile, error) {
	body, err := os.ReadFile(path)
	if err != nil {
		return manifestFile{}, err
	}
	body = bytesTrimBOM(body)
	var parsed manifestFile
	if err := json.Unmarshal(body, &parsed); err != nil {
		return manifestFile{}, err
	}
	return parsed, nil
}

func bytesTrimBOM(body []byte) []byte {
	return []byte(strings.TrimPrefix(string(body), "\uFEFF"))
}

func acceptableCurrent(file manifestFile) bool {
	if file.Name != productName {
		return false
	}
	if file.Key != "" {
		return file.Key == expectedKey
	}
	return file.Specific.Gecko.ID == expectedGecko
}

func sameIdentity(current, next manifestFile) bool {
	if !acceptableCurrent(current) || next.Name != productName {
		return false
	}
	if current.Key != "" {
		return next.Key == current.Key
	}
	return next.Key == "" && next.Specific.Gecko.ID == expectedGecko
}
