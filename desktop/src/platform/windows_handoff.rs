//! A launch made while Zephium is already open, which is what a link clicked in
//! another program is, hands its command line to the open window before doing
//! any of its own startup. The message is the one the single-instance plugin
//! sends and receives; the plugin still covers whatever this misses.

use windows::core::HSTRING;
use windows::Win32::Foundation::{LPARAM, WPARAM};
use windows::Win32::System::DataExchange::COPYDATASTRUCT;
use windows::Win32::UI::WindowsAndMessaging::{
    AllowSetForegroundWindow, FindWindowW, GetWindowThreadProcessId, SendMessageW, WM_COPYDATA,
};

/// tauri-plugin-single-instance's tag for its command line message.
const PLUGIN_MESSAGE: usize = 1542;

fn message(cwd: &str, arguments: &[String]) -> Vec<u8> {
    format!("{cwd}|{}\0", arguments.join("|")).into_bytes()
}

/// True when an open instance took this launch, which should then exit.
pub fn forward_to_open_instance(identifier: &str) -> bool {
    let class = HSTRING::from(format!("{identifier}-sic"));
    let name = HSTRING::from(format!("{identifier}-siw"));
    // SAFETY: both strings are NUL-terminated and outlive the call.
    let Ok(window) = (unsafe { FindWindowW(&class, &name) }) else {
        return false;
    };
    let mut process = 0;
    // SAFETY: `process` is a writable u32 for the duration of the call.
    unsafe { GetWindowThreadProcessId(window, Some(&mut process)) };
    if process == 0 {
        return false;
    }
    // Lets the open instance bring its window to the front.
    // SAFETY: takes a process id by value.
    let _ = unsafe { AllowSetForegroundWindow(process) };
    let cwd = std::env::current_dir().unwrap_or_default();
    let arguments: Vec<String> = std::env::args().collect();
    let bytes = message(cwd.to_str().unwrap_or_default(), &arguments);
    let Ok(length) = u32::try_from(bytes.len()) else {
        return false;
    };
    let data = COPYDATASTRUCT {
        dwData: PLUGIN_MESSAGE,
        cbData: length,
        lpData: bytes.as_ptr().cast_mut().cast(),
    };
    // SAFETY: WM_COPYDATA is synchronous, so `data` and `bytes` outlive it,
    // and the receiver only reads them.
    let taken = unsafe {
        SendMessageW(
            window,
            WM_COPYDATA,
            Some(WPARAM(0)),
            Some(LPARAM(std::ptr::from_ref(&data) as isize)),
        )
    };
    taken.0 == 1
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_message_is_the_plugins() {
        let arguments = ["zephium.exe".to_owned(), "https://a.example/".to_owned()];
        assert_eq!(
            super::message(r"C:\here", &arguments),
            b"C:\\here|zephium.exe|https://a.example/\0"
        );
    }
}
