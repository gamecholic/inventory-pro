#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#define COBJMACROS
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <shobjidl.h>
#include <shlobj.h>
#include <shellapi.h>
#include <iphlpapi.h>
#include <objbase.h>
#include <string.h>
#include <stdio.h>

static char g_out[65536];

static int utf8_to_wide(const unsigned char *s, size_t n, wchar_t *out, int cap) {
    if (cap <= 0) return 0;
    if (!s || n == 0) { out[0] = 0; return 0; }
    int need = MultiByteToWideChar(CP_UTF8, 0, (const char *)s, (int)n, NULL, 0);
    if (need <= 0) { out[0] = 0; return 0; }
    if (need >= cap) need = cap - 1;
    int got = MultiByteToWideChar(CP_UTF8, 0, (const char *)s, (int)n, out, need);
    if (got < 0) got = 0;
    out[got] = 0;
    return got;
}

static const char *wide_to_out(const wchar_t *w) {
    if (!w) { g_out[0] = 0; return g_out; }
    int need = WideCharToMultiByte(CP_UTF8, 0, w, -1, g_out, (int)sizeof(g_out), NULL, NULL);
    if (need <= 0) g_out[0] = 0;
    g_out[sizeof(g_out) - 1] = 0;
    return g_out;
}

static const char *wide_to_out_n(const wchar_t *w, int len) {
    if (!w || len <= 0) { g_out[0] = 0; return g_out; }
    int need = WideCharToMultiByte(CP_UTF8, 0, w, len, g_out, (int)sizeof(g_out) - 1, NULL, NULL);
    if (need < 0) need = 0;
    g_out[need] = 0;
    return g_out;
}

__declspec(dllexport) const char *wn_run_get(const unsigned char *name, size_t n) {
    wchar_t wn[512];
    utf8_to_wide(name, n, wn, 512);
    HKEY key;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_READ, &key) != ERROR_SUCCESS)
        return NULL;
    wchar_t val[4096];
    DWORD cb = sizeof(val) - 2;
    DWORD type = 0;
    LONG rc = RegQueryValueExW(key, wn, NULL, &type, (LPBYTE)val, &cb);
    RegCloseKey(key);
    if (rc != ERROR_SUCCESS || (type != REG_SZ && type != REG_EXPAND_SZ)) return NULL;
    int len = (int)(cb / sizeof(wchar_t));
    while (len > 0 && val[len - 1] == 0) len--;
    return wide_to_out_n(val, len);
}

__declspec(dllexport) int wn_run_set(const unsigned char *name, size_t n, const unsigned char *value, size_t vn) {
    wchar_t wn[512], wv[4096];
    utf8_to_wide(name, n, wn, 512);
    int vlen = utf8_to_wide(value, vn, wv, 4096);
    HKEY key;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, NULL, 0, KEY_SET_VALUE, NULL, &key, NULL) != ERROR_SUCCESS)
        return 0;
    LONG rc = RegSetValueExW(key, wn, 0, REG_SZ, (const BYTE *)wv, (DWORD)((vlen + 1) * sizeof(wchar_t)));
    RegCloseKey(key);
    return rc == ERROR_SUCCESS ? 1 : 0;
}

__declspec(dllexport) int wn_run_delete(const unsigned char *name, size_t n) {
    wchar_t wn[512];
    utf8_to_wide(name, n, wn, 512);
    HKEY key;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_SET_VALUE, &key) != ERROR_SUCCESS)
        return 1;
    LONG rc = RegDeleteValueW(key, wn);
    RegCloseKey(key);
    return (rc == ERROR_SUCCESS || rc == ERROR_FILE_NOT_FOUND) ? 1 : 0;
}

static int parse_filters(const wchar_t *src, COMDLG_FILTERSPEC *specs, wchar_t *buf, int specs_cap) {
    if (!src || !src[0]) return 0;
    int count = 0;
    int blen = 0;
    const wchar_t *p = src;
    while (*p && count < specs_cap) {
        const wchar_t *bar = wcschr(p, L'|');
        if (!bar) break;
        const wchar_t *pat = bar + 1;
        const wchar_t *next = wcschr(pat, L'|');
        int name_len = (int)(bar - p);
        int pat_len = next ? (int)(next - pat) : (int)wcslen(pat);
        if (name_len <= 0 || pat_len <= 0) break;
        if (blen + name_len + 1 + pat_len + 1 >= 4000) break;
        wchar_t *name_copy = buf + blen;
        memcpy(name_copy, p, (size_t)name_len * sizeof(wchar_t));
        name_copy[name_len] = 0;
        blen += name_len + 1;
        wchar_t *pat_copy = buf + blen;
        memcpy(pat_copy, pat, (size_t)pat_len * sizeof(wchar_t));
        pat_copy[pat_len] = 0;
        blen += pat_len + 1;
        specs[count].pszName = name_copy;
        specs[count].pszSpec = pat_copy;
        count++;
        if (!next) break;
        p = next + 1;
    }
    return count;
}

/* kind: 0 open file, 1 save file, 2 select folder. Returns NULL on cancel/error. */
__declspec(dllexport) const char *wn_dialog(unsigned int kind, const unsigned char *title, size_t tn,
                                            const unsigned char *initial, size_t in,
                                            const unsigned char *filters, size_t fn) {
    g_out[0] = 0;
    HRESULT hr = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    int did_init = SUCCEEDED(hr);
    IFileDialog *dlg = NULL;
    const char *result = NULL;
    wchar_t wtitle[512], winitial[4096], wfilters[4096];
    utf8_to_wide(title, tn, wtitle, 512);
    utf8_to_wide(initial, in, winitial, 4096);
    utf8_to_wide(filters, fn, wfilters, 4096);

    if (kind == 2) {
        hr = CoCreateInstance(&CLSID_FileOpenDialog, NULL, CLSCTX_INPROC_SERVER, &IID_IFileOpenDialog, (void **)&dlg);
    } else if (kind == 1) {
        hr = CoCreateInstance(&CLSID_FileSaveDialog, NULL, CLSCTX_INPROC_SERVER, &IID_IFileSaveDialog, (void **)&dlg);
    } else {
        hr = CoCreateInstance(&CLSID_FileOpenDialog, NULL, CLSCTX_INPROC_SERVER, &IID_IFileOpenDialog, (void **)&dlg);
    }
    if (SUCCEEDED(hr) && dlg) {
        DWORD opts = 0;
        IFileDialog_GetOptions(dlg, &opts);
        opts |= FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR | FOS_PATHMUSTEXIST;
        if (kind == 2) {
            opts |= FOS_PICKFOLDERS;
        } else {
            opts |= FOS_FILEMUSTEXIST;
            if (kind == 1) opts &= ~(DWORD)FOS_FILEMUSTEXIST;
        }
        IFileDialog_SetOptions(dlg, opts);
        if (wtitle[0]) IFileDialog_SetTitle(dlg, wtitle);

        if (winitial[0]) {
            /* If the initial path exists as a file, preselect it and start in its folder. */
            DWORD attrs = GetFileAttributesW(winitial);
            wchar_t folder[4096];
            wchar_t leaf[1024];
            leaf[0] = 0;
            folder[0] = 0;
            if (attrs != INVALID_FILE_ATTRIBUTES && !(attrs & FILE_ATTRIBUTE_DIRECTORY) && kind != 2) {
                const wchar_t *slash = wcsrchr(winitial, L'\\');
                if (slash) {
                    size_t dl = (size_t)(slash - winitial);
                    if (dl >= 4096) dl = 4095;
                    memcpy(folder, winitial, dl * sizeof(wchar_t));
                    folder[dl] = 0;
                    wcsncpy(leaf, slash + 1, 1023);
                    leaf[1023] = 0;
                }
            } else {
                wcsncpy(folder, winitial, 4095);
                folder[4095] = 0;
            }
            if (folder[0]) {
                IShellItem *si = NULL;
                if (SUCCEEDED(SHCreateItemFromParsingName(folder, NULL, &IID_IShellItem, (void **)&si)) && si) {
                    IFileDialog_SetFolder(dlg, si);
                    IShellItem_Release(si);
                }
            }
            if (leaf[0]) IFileDialog_SetFileName(dlg, leaf);
        }

        if (kind != 2 && wfilters[0]) {
            COMDLG_FILTERSPEC specs[32];
            wchar_t fbuf[4096];
            int nf = parse_filters(wfilters, specs, fbuf, 32);
            if (nf > 0) IFileDialog_SetFileTypes(dlg, (UINT)nf, specs);
        }

        HWND owner = GetForegroundWindow();
        hr = IFileDialog_Show(dlg, owner);
        if (SUCCEEDED(hr)) {
            IShellItem *item = NULL;
            hr = IFileDialog_GetResult(dlg, &item);
            if (SUCCEEDED(hr) && item) {
                PWSTR path = NULL;
                if (SUCCEEDED(IShellItem_GetDisplayName(item, SIGDN_FILESYSPATH, &path)) && path) {
                    wide_to_out(path);
                    if (g_out[0]) result = g_out;
                    CoTaskMemFree(path);
                }
                IShellItem_Release(item);
            }
        }
        IFileDialog_Release(dlg);
    }
    if (did_init) CoUninitialize();
    return result;
}

__declspec(dllexport) int wn_shell_open(const unsigned char *path, size_t n) {
    wchar_t wp[4096];
    utf8_to_wide(path, n, wp, 4096);
    HINSTANCE r = ShellExecuteW(NULL, L"open", wp, NULL, NULL, SW_SHOWNORMAL);
    return ((INT_PTR)r > 32) ? 1 : 0;
}

__declspec(dllexport) int wn_shell_runas(const unsigned char *program, size_t pn, const unsigned char *params, size_t prn,
                                         const unsigned char *cwd, size_t cn, unsigned int wait) {
    wchar_t wp[4096], wargs[8192], wcwd[4096];
    utf8_to_wide(program, pn, wp, 4096);
    utf8_to_wide(params, prn, wargs, 8192);
    utf8_to_wide(cwd, cn, wcwd, 4096);
    SHELLEXECUTEINFOW sei;
    memset(&sei, 0, sizeof(sei));
    sei.cbSize = sizeof(sei);
    sei.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_FLAG_NO_UI;
    sei.hwnd = GetForegroundWindow();
    sei.lpVerb = L"runas";
    sei.lpFile = wp;
    sei.lpParameters = wargs[0] ? wargs : NULL;
    sei.lpDirectory = wcwd[0] ? wcwd : NULL;
    sei.nShow = SW_HIDE;
    if (!ShellExecuteExW(&sei)) return 0;
    int ok = 1;
    if (wait && sei.hProcess) {
        WaitForSingleObject(sei.hProcess, 120000);
        DWORD code = 0;
        ok = GetExitCodeProcess(sei.hProcess, &code) && code == 0 ? 1 : 0;
    }
    if (sei.hProcess) CloseHandle(sei.hProcess);
    return ok;
}

__declspec(dllexport) int wn_spawn(const unsigned char *program, size_t pn, const unsigned char *params, size_t prn,
                                   const unsigned char *cwd, size_t cn,
                                   const unsigned char *e1n, size_t e1nn, const unsigned char *e1v, size_t e1vn,
                                   const unsigned char *e2n, size_t e2nn, const unsigned char *e2v, size_t e2vn,
                                   const unsigned char *e3n, size_t e3nn, const unsigned char *e3v, size_t e3vn) {
    wchar_t wp[4096], wargs[8192], wcwd[4096], wcmd[12288];
    utf8_to_wide(program, pn, wp, 4096);
    utf8_to_wide(params, prn, wargs, 8192);
    utf8_to_wide(cwd, cn, wcwd, 4096);
    wchar_t we1n[256], we1v[4096], we2n[256], we2v[4096], we3n[256], we3v[4096];
    int has1 = e1nn > 0 && e1n != NULL;
    int has2 = e2nn > 0 && e2n != NULL;
    int has3 = e3nn > 0 && e3n != NULL;
    if (has1) {
        utf8_to_wide(e1n, e1nn, we1n, 256);
        utf8_to_wide(e1v, e1vn, we1v, 4096);
        SetEnvironmentVariableW(we1n, we1v);
    }
    if (has2) {
        utf8_to_wide(e2n, e2nn, we2n, 256);
        utf8_to_wide(e2v, e2vn, we2v, 4096);
        SetEnvironmentVariableW(we2n, we2v);
    }
    if (has3) {
        utf8_to_wide(e3n, e3nn, we3n, 256);
        utf8_to_wide(e3v, e3vn, we3v, 4096);
        SetEnvironmentVariableW(we3n, we3v);
    }
    if (wargs[0]) {
        _snwprintf(wcmd, 12287, L"\"%ls\" %ls", wp, wargs);
    } else {
        _snwprintf(wcmd, 12287, L"\"%ls\"", wp);
    }
    wcmd[12287] = 0;
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    memset(&si, 0, sizeof(si));
    memset(&pi, 0, sizeof(pi));
    si.cb = sizeof(si);
    DWORD flags = CREATE_NEW_PROCESS_GROUP | DETACHED_PROCESS;
    BOOL ok = CreateProcessW(wp, wcmd, NULL, NULL, FALSE, flags, NULL, wcwd[0] ? wcwd : NULL, &si, &pi);
    if (has1) SetEnvironmentVariableW(we1n, NULL);
    if (has2) SetEnvironmentVariableW(we2n, NULL);
    if (has3) SetEnvironmentVariableW(we3n, NULL);
    if (ok) {
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        return 1;
    }
    return 0;
}

__declspec(dllexport) int wn_kill(unsigned int pid) {
    HANDLE h = OpenProcess(PROCESS_TERMINATE, FALSE, (DWORD)pid);
    if (!h) return 0;
    BOOL ok = TerminateProcess(h, 1);
    CloseHandle(h);
    return ok ? 1 : 0;
}

__declspec(dllexport) int wn_wait_pid(unsigned int pid, unsigned int ms) {
    HANDLE h = OpenProcess(SYNCHRONIZE, FALSE, (DWORD)pid);
    if (!h) return 1;
    DWORD r = WaitForSingleObject(h, ms);
    CloseHandle(h);
    return r == WAIT_OBJECT_0 ? 1 : 0;
}

__declspec(dllexport) int wn_message_box(const unsigned char *title, size_t tn, const unsigned char *text, size_t xn) {
    wchar_t wt[512], wx[4096];
    utf8_to_wide(title, tn, wt, 512);
    utf8_to_wide(text, xn, wx, 4096);
    MessageBoxW(NULL, wx, wt, MB_OK | MB_ICONERROR | MB_SETFOREGROUND | MB_TOPMOST);
    return 1;
}

struct ip_score { DWORD addr; int score; };
static int __stdcall enum_ip_cb(PIP_ADAPTER_ADDRESSES aa, PVOID ctx) {
    struct ip_score *best = (struct ip_score *)ctx;
    if (aa->OperStatus != IfOperStatusUp) return 1;
    if (aa->IfType == IF_TYPE_SOFTWARE_LOOPBACK || aa->IfType == IF_TYPE_TUNNEL) return 1;
    PIP_ADAPTER_UNICAST_ADDRESS ua = aa->FirstUnicastAddress;
    while (ua) {
        if (ua->Address.lpSockaddr && ua->Address.lpSockaddr->sa_family == AF_INET) {
            DWORD ip = ntohl(((struct sockaddr_in *)ua->Address.lpSockaddr)->sin_addr.s_addr);
            unsigned int o1 = (ip >> 24) & 255, o2 = (ip >> 16) & 255;
            int score = 3;
            if (o1 == 192 && o2 == 168) score = 0;
            else if (o1 == 10) score = 1;
            else if (o1 == 172 && o2 >= 16 && o2 <= 31) score = 2;
            if (!best->addr || score < best->score || (score == best->score && ip < best->addr)) {
                best->addr = ip;
                best->score = score;
            }
        }
        ua = ua->Next;
    }
    return 1;
}

__declspec(dllexport) const char *wn_lan_ip(void) {
    ULONG size = 32 * 1024;
    IP_ADAPTER_ADDRESSES *buf = (IP_ADAPTER_ADDRESSES *)HeapAlloc(GetProcessHeap(), 0, size);
    if (!buf) return NULL;
    ULONG rc = GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER, NULL, buf, &size);
    struct ip_score best = { 0, 99 };
    if (rc == NO_ERROR) {
        PIP_ADAPTER_ADDRESSES aa = buf;
        while (aa) {
            enum_ip_cb(aa, &best);
            aa = aa->Next;
        }
    }
    HeapFree(GetProcessHeap(), 0, buf);
    if (!best.addr) return NULL;
    snprintf(g_out, sizeof(g_out), "%lu.%lu.%lu.%lu",
             (best.addr >> 24) & 255, (best.addr >> 16) & 255, (best.addr >> 8) & 255, best.addr & 255);
    return g_out;
}

__declspec(dllexport) int wn_sync_overlay(const unsigned char *path, size_t n) {
    wchar_t wp[4096];
    utf8_to_wide(path, n, wp, 4096);
    if (GetFileAttributesW(wp) == INVALID_FILE_ATTRIBUTES) return -1;
    SHFILEINFOW info;
    memset(&info, 0, sizeof(info));
    DWORD_PTR r = SHGetFileInfoW(wp, 0, &info, sizeof(info), SHGFI_ICON | SHGFI_SMALLICON | SHGFI_OVERLAYINDEX);
    int overlay = -1;
    if (info.hIcon) {
        overlay = (int)((info.iIcon >> 24) & 0xFF);
        if (r == 0) overlay = -1;
        DestroyIcon(info.hIcon);
    }
    if (r == 0) return -1;
    return overlay;
}

__declspec(dllexport) int wn_is_dir(const unsigned char *path, size_t n) {
    wchar_t wp[4096];
    utf8_to_wide(path, n, wp, 4096);
    DWORD a = GetFileAttributesW(wp);
    return (a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY)) ? 1 : 0;
}

__declspec(dllexport) int wn_is_file(const unsigned char *path, size_t n) {
    wchar_t wp[4096];
    utf8_to_wide(path, n, wp, 4096);
    DWORD a = GetFileAttributesW(wp);
    return (a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY)) ? 1 : 0;
}

__declspec(dllexport) const char *wn_self_exe(void) {
    wchar_t buf[4096];
    DWORD n = GetModuleFileNameW(NULL, buf, 4096);
    if (n == 0 || n >= 4096) return NULL;
    buf[n] = 0;
    return wide_to_out(buf);
}

__declspec(dllexport) void wn_sleep(unsigned int ms) {
    Sleep(ms);
}

__declspec(dllexport) const char *wn_special_folder(int csidl) {
    wchar_t buf[4096];
    if (!SUCCEEDED(SHGetFolderPathW(NULL, csidl, NULL, 0, buf))) return NULL;
    return wide_to_out(buf);
}
