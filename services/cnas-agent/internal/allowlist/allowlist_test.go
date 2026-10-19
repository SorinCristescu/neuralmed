package allowlist

import "testing"

func TestAllowlist(t *testing.T) {
	ok := []string{
		"https://www.siui.ro/axis2/services/X",
		"https://sipe.siui.ro:444/ws",
		"https://testsiui.siui.ro:443/",
		"https://TESTSIPE.siui.ro",
	}
	bad := []string{
		"http://www.siui.ro/",           // not https
		"https://www.siui.ro:8443/",     // port
		"https://www.siui.ro:80/",       // port
		"https://siui.ro/",              // not listed
		"https://evil.siui.ro/",         // not listed
		"https://www.siui.ro.evil.com/", // suffix trick
		"https://www.siui.ro./",         // trailing dot
		"https://user@www.siui.ro/",     // userinfo
		"https://193.0.2.1/",            // IP literal
		"https://app.neuralmed.ro/",     // our own app
	}
	for _, u := range ok {
		if _, err := CheckURL(u); err != nil {
			t.Errorf("%s refused: %v", u, err)
		}
	}
	for _, u := range bad {
		if _, err := CheckURL(u); err == nil {
			t.Errorf("%s accepted", u)
		}
	}
	if Check("sipe.siui.ro", 22) == nil {
		t.Error("port 22 accepted")
	}
}
