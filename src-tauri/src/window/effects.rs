use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{command, WebviewWindow};

/// Last stealth state requested for the main window, so secondary windows
/// (file preview) can match it when they open.
static STEALTH: AtomicBool = AtomicBool::new(true);

/// Whether stealth (capture-hidden) is currently requested.
pub fn is_stealth() -> bool {
    STEALTH.load(Ordering::Relaxed)
}

/// Applies the current stealth state to a newly created secondary window.
pub fn apply_current_stealth(window: &WebviewWindow) -> Result<(), String> {
    let hidden = is_stealth();
    #[cfg(target_os = "windows")]
    {
        windows_impl::set_capture_hidden(window, hidden)?;
    }
    #[cfg(target_os = "macos")]
    {
        macos_impl::set_capture_hidden(window, hidden)?;
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let _ = (window, hidden);
    }
    Ok(())
}

/// Re-asserts stealth on a window if the OS-level state has drifted. Tauri's
/// windowing layer rewrites a window's extended style on show/focus/state
/// changes, which strips our tool-window bit and can reset display affinity,
/// so this runs from window events. Cheap no-op when nothing changed.
pub fn reassert_stealth(window: &tauri::Window) {
    #[cfg(target_os = "windows")]
    {
        if is_stealth() {
            if let Ok(h) = window.hwnd() {
                windows_impl::apply_raw(windows::Win32::Foundation::HWND(h.0), true);
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
    }
}

/// Sets the true OS-level window alpha (not CSS opacity), so the whole
/// composited window becomes see-through rather than just its content fading.
#[command]
pub fn set_window_opacity(window: WebviewWindow, alpha: f64) -> Result<(), String> {
    let alpha = alpha.clamp(0.0, 1.0);

    #[cfg(target_os = "windows")]
    {
        windows_impl::set_opacity(&window, alpha).map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "macos")]
    {
        macos_impl::set_opacity(&window, alpha).map_err(|e| e.to_string())?;
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let _ = (&window, alpha);
        return Err("window opacity is not yet implemented on this platform".into());
    }

    Ok(())
}

/// Excludes (or re-includes) the window from screenshots, screen shares, and
/// screen recordings, while it remains fully visible/interactive locally.
/// On Windows, stealth also drops the taskbar button and keeps the window out of
/// Alt+Tab and browser "share a window" pickers (Chrome/Meet/Zoom list only
/// app windows, not tool windows). Ace stays reachable via tray + shortcut.
/// Applied to the main window and to the file-preview window when it exists.
#[command]
pub fn set_capture_hidden(window: WebviewWindow, hidden: bool) -> Result<(), String> {
    STEALTH.store(hidden, Ordering::Relaxed);
    {
        use tauri::Manager;
        if let Some(preview) = window.app_handle().get_webview_window("file-preview") {
            if preview.label() != window.label() {
                let _ = apply_current_stealth(&preview);
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        windows_impl::set_capture_hidden(&window, hidden).map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "macos")]
    {
        macos_impl::set_capture_hidden(&window, hidden).map_err(|e| e.to_string())?;
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let _ = (&window, hidden);
        return Err(
            "capture-hiding has no OS-level primitive on this platform; use the panic-hide shortcut instead"
                .into(),
        );
    }

    Ok(())
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use tauri::WebviewWindow;
    use windows::core::w;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowDisplayAffinity, GetWindowLongPtrW, GetWindowTextLengthW,
        SetLayeredWindowAttributes, SetWindowDisplayAffinity, SetWindowTextW,
        SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, LWA_ALPHA, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WDA_EXCLUDEFROMCAPTURE,
        WDA_NONE, WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_TOOLWINDOW,
    };

    fn hwnd(window: &WebviewWindow) -> Result<HWND, String> {
        window
            .hwnd()
            .map(|h| HWND(h.0))
            .map_err(|e| e.to_string())
    }

    pub fn set_opacity(window: &WebviewWindow, alpha: f64) -> Result<(), String> {
        let hwnd = hwnd(window)?;
        unsafe {
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style | (WS_EX_LAYERED.0 as isize));
            let byte = (alpha * 255.0).round() as u8;
            SetLayeredWindowAttributes(hwnd, windows::Win32::Foundation::COLORREF(0), byte, LWA_ALPHA)
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// Applies (or removes) stealth on a raw window handle. Idempotent: only
    /// touches state that differs, so it is safe to call from window events.
    pub fn apply_raw(hwnd: HWND, hidden: bool) {
        unsafe {
            let want = if hidden { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE };
            let mut cur: u32 = u32::MAX;
            let _ = GetWindowDisplayAffinity(hwnd, &mut cur);
            if cur != want.0 {
                let _ = SetWindowDisplayAffinity(hwnd, want);
            }

            // Tool-window style: no taskbar button and not in Alt+Tab.
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let tool = WS_EX_TOOLWINDOW.0 as isize;
            let app = WS_EX_APPWINDOW.0 as isize;
            let new_ex = if hidden { (ex | tool) & !app } else { ex & !tool };
            if new_ex != ex {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_ex);
                let _ = SetWindowPos(
                    hwnd,
                    HWND::default(),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }

            // Browser share pickers (Chrome/Edge via WebRTC) skip untitled
            // windows, so blank the title while stealthed.
            if hidden && GetWindowTextLengthW(hwnd) > 0 {
                let _ = SetWindowTextW(hwnd, w!(""));
            }
        }
    }

    pub fn set_capture_hidden(window: &WebviewWindow, hidden: bool) -> Result<(), String> {
        let hwnd = hwnd(window)?;
        apply_raw(hwnd, hidden);
        if !hidden {
            let _ = window.set_title("Ace");
        }
        // The shell caches taskbar tabs; update it directly too.
        let _ = window.set_skip_taskbar(hidden);
        Ok(())
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use objc::runtime::Object;
    use objc::{msg_send, sel, sel_impl};
    use tauri::WebviewWindow;

    // NSWindowSharingType values: excluding a window from capture uses `None`.
    const NS_WINDOW_SHARING_NONE: u64 = 0;
    const NS_WINDOW_SHARING_READ_ONLY: u64 = 1;

    fn ns_window(window: &WebviewWindow) -> Result<*mut Object, String> {
        let ptr = window.ns_window().map_err(|e| e.to_string())? as *mut Object;
        if ptr.is_null() {
            return Err("no NSWindow handle".into());
        }
        Ok(ptr)
    }

    pub fn set_opacity(window: &WebviewWindow, alpha: f64) -> Result<(), String> {
        let ns_window = ns_window(window)?;
        unsafe {
            // A window must be non-opaque for alpha < 1 to composite through.
            let _: () = msg_send![ns_window, setOpaque: (alpha >= 1.0)];
            let _: () = msg_send![ns_window, setAlphaValue: alpha];
        }
        Ok(())
    }

    pub fn set_capture_hidden(window: &WebviewWindow, hidden: bool) -> Result<(), String> {
        let ns_window = ns_window(window)?;
        // sharingType = .none makes AppKit exclude the window from screenshots,
        // screen recordings, and screen sharing — the macOS analogue of Windows'
        // WDA_EXCLUDEFROMCAPTURE.
        let sharing_type: u64 = if hidden {
            NS_WINDOW_SHARING_NONE
        } else {
            NS_WINDOW_SHARING_READ_ONLY
        };
        unsafe {
            let _: () = msg_send![ns_window, setSharingType: sharing_type];
        }
        Ok(())
    }
}
