//! The natural voice: Piper, a neural engine that runs on this computer. The engine and
//! the voice are downloaded on request, and checked before anything is run.

use std::{
    fs,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::Mutex,
};

use sha2::{Digest, Sha256};

struct Download {
    url: &'static str,
    name: &'static str,
    sha256: &'static str,
}

const ENGINE: Download = Download {
    url: "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip",
    name: "piper.zip",
    sha256: "f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea",
};

macro_rules! voice_url {
    ($file:literal) => {
        concat!(
            "https://huggingface.co/rhasspy/piper-voices/resolve/",
            "670c4b326e8dfbdbbe6c14a9c5f56d4bb93dcd05/es/es_AR/daniela/high/",
            $file
        )
    };
}

const MODEL: Download = Download {
    url: voice_url!("es_AR-daniela-high.onnx"),
    name: "es_AR-daniela-high.onnx",
    sha256: "7ceb1fc0dab349418c5b54a639ae9ee595212d7c9ea422220d8419163d5cc985",
};

const CONFIG: Download = Download {
    url: voice_url!("es_AR-daniela-high.onnx.json"),
    name: "es_AR-daniela-high.onnx.json",
    sha256: "aedbf69647e1d754c62ecf8e0366ca5f16af3e768e3c6b5329af6eb6bde3852b",
};

/// A Piper process kept running, so the voice is loaded only once.
struct Engine {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub struct Piper {
    dir: PathBuf,
    engine: Mutex<Option<Engine>>,
    installing: Mutex<()>,
}

impl Piper {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            engine: Mutex::new(None),
            installing: Mutex::new(()),
        }
    }

    fn exe(&self) -> PathBuf {
        self.dir.join("piper").join("piper.exe")
    }

    pub fn installed(&self) -> bool {
        self.exe().is_file()
            && self.dir.join(MODEL.name).is_file()
            && self.dir.join(CONFIG.name).is_file()
    }

    pub fn install(&self) -> Result<(), String> {
        let _one = self.installing.lock().map_err(|e| e.to_string())?;
        fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        // The voice used before this one.
        for old in ["es_MX-claude-high.onnx", "es_MX-claude-high.onnx.json"] {
            let _ = fs::remove_file(self.dir.join(old));
        }
        for file in [&MODEL, &CONFIG] {
            if !self.dir.join(file.name).is_file() {
                download(file, &self.dir)?;
            }
        }
        if !self.exe().is_file() {
            let archive = download(&ENGINE, &self.dir)?;
            // Unpacked aside and renamed, so a half-written engine is never run.
            let staging = self.dir.join("staging");
            let _ = fs::remove_dir_all(&staging);
            let file = fs::File::open(&archive).map_err(|e| e.to_string())?;
            zip::ZipArchive::new(file)
                .and_then(|mut zip| zip.extract(&staging))
                .map_err(|e| e.to_string())?;
            let _ = fs::remove_dir_all(self.dir.join("piper"));
            fs::rename(staging.join("piper"), self.dir.join("piper")).map_err(|e| e.to_string())?;
            let _ = fs::remove_dir_all(&staging);
            let _ = fs::remove_file(archive);
        }
        Ok(())
    }

    /// The WAV audio of a sentence.
    pub fn say(&self, text: &str) -> Result<Vec<u8>, String> {
        if !self.installed() {
            return Err("La voz natural no está instalada.".into());
        }
        let mut slot = self.engine.lock().map_err(|e| e.to_string())?;
        if slot.is_none() {
            *slot = Some(self.start()?);
        }
        let wav = self.dir.join("sentence.wav");
        let result = slot
            .as_mut()
            .ok_or_else(|| "Piper no arrancó.".to_owned())
            .and_then(|engine| speak(engine, text, &wav));
        if result.is_err() {
            // The next sentence starts a new process.
            *slot = None;
        }
        result
    }

    fn start(&self) -> Result<Engine, String> {
        let mut command = Command::new(self.exe());
        command
            .arg("--model")
            .arg(self.dir.join(MODEL.name))
            .args(["--json-input", "--quiet"])
            // Less random variation and a slightly slower pace: words come out clearer.
            .args(["--noise_scale", "0.333", "--noise_w", "0.333"])
            .args(["--length_scale", "1.1"])
            .current_dir(&self.dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        hide(&mut command);
        let mut child = command
            .spawn()
            .map_err(|e| format!("Piper no arrancó: {e}"))?;
        let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
            return Err("Piper no arrancó.".into());
        };
        Ok(Engine {
            child,
            input,
            output: BufReader::new(output),
        })
    }
}

/// Piper prints the name of each file once it is written.
fn speak(engine: &mut Engine, text: &str, wav: &Path) -> Result<Vec<u8>, String> {
    let _ = fs::remove_file(wav);
    // A relative name: the process runs in the folder, whatever letters its path has.
    let line = serde_json::json!({ "text": text, "output_file": "sentence.wav" });
    writeln!(engine.input, "{line}").map_err(|e| e.to_string())?;
    let mut done = String::new();
    if engine
        .output
        .read_line(&mut done)
        .map_err(|e| e.to_string())?
        == 0
    {
        return Err("Piper se cerró.".into());
    }
    fs::read(wav).map_err(|e| e.to_string())
}

/// No console window flashes up.
fn hide(command: &mut Command) {
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(command, 0x0800_0000);
}

/// Fetched with the `curl` that ships with Windows, and kept only if it is the very file
/// that was tested.
fn download(file: &Download, dir: &Path) -> Result<PathBuf, String> {
    let part = dir.join(format!("{}.part", file.name));
    let root = std::env::var_os("SystemRoot").ok_or("No se encontró Windows.")?;
    let mut command = Command::new(Path::new(&root).join("System32").join("curl.exe"));
    command
        .args(["-sSfL", "--proto", "=https", "--output"])
        .arg(&part)
        .arg(file.url);
    hide(&mut command);
    let status = command.status().map_err(|e| e.to_string())?;
    if !status.success() {
        return Err("No se pudo descargar la voz. Revisa tu conexión.".into());
    }
    if !matches(&part, file.sha256)? {
        let _ = fs::remove_file(&part);
        return Err("La descarga no es la esperada y se ha descartado.".into());
    }
    let target = dir.join(file.name);
    fs::rename(&part, &target).map_err(|e| e.to_string())?;
    Ok(target)
}

fn matches(path: &Path, sha256: &str) -> Result<bool, String> {
    let mut hash = Sha256::new();
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut buffer = vec![0; 64 * 1024];
    loop {
        let read = std::io::Read::read(&mut file, &mut buffer).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        hash.update(&buffer[..read]);
    }
    let hex: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    Ok(hex == sha256)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_expected_file_passes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a");
        fs::write(&path, "abc").unwrap();
        let abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert!(matches(&path, abc).unwrap());
        fs::write(&path, "abd").unwrap();
        assert!(!matches(&path, abc).unwrap());
    }
}
