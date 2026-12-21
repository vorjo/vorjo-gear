// A few facts the manifest check needs that your computer can't know on its own.
// checkManifest sets these for one check at a time.
//
//   local         Allow http://localhost and 127.0.0.1 addresses. Only the local simulator
//                 does this. Vorjo itself never accepts them.
//   ownHost       Vorjo's own domain names. An admin page can never live on one of them.
//   isDisposable  Throwaway email domains. The SDK knows only a few, so Vorjo may still refuse
//                 an address that the SDK let through.
export const VORJO_HOSTS = [
    "vorjo.com",
    "www.vorjo.com",
    "portal.vorjo.com",
    "api.vorjo.com",
    "vorjo.app",
];
const SUFFIXES = [".vorjo.app", ".vorjo.site"];
const THROWAWAY = [
    "mailinator.com",
    "guerrillamail.com",
    "10minutemail.com",
    "temp-mail.org",
    "yopmail.com",
    "trashmail.com",
    "sharklasers.com",
    "getnada.com",
    "dispostable.com",
    "maildrop.cc",
];

export const env = {
    local: false,
    ownHost: (h) => {
        h = String(h || "").toLowerCase();
        return VORJO_HOSTS.includes(h) || SUFFIXES.some((s) => h.endsWith(s));
    },
    isDisposable: (e) => {
        const d = String(e || "")
            .toLowerCase()
            .split("@")
            .pop();
        return THROWAWAY.some((x) => d === x || d.endsWith(`.${x}`));
    },
};
