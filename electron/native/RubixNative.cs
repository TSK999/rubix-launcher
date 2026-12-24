// Rubix native Windows service. One small console program driven over stdin/stdout with JSON lines.
// Written in C# 5 so Windows PowerShell's built-in compiler (Add-Type) can build it without extra tools.
// It never injects into, reads memory of, or terminates a game. Pausing uses SuspendThread and is refused
// whenever an anti-cheat product is detected or Windows denies access.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

namespace RubixNative {
  public static class Host {
    static readonly object OutLock = new object();
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

    static void Write(Dictionary<string, object> d) {
      lock (OutLock) { Console.Out.WriteLine(Json.Serialize(d)); Console.Out.Flush(); }
    }
    public static void Emit(string name, string source) {
      var d = new Dictionary<string, object>();
      d["event"] = name; d["source"] = source;
      Write(d);
    }
    static string Str(Dictionary<string, object> req, string key) {
      object v; return req.TryGetValue(key, out v) && v != null ? Convert.ToString(v) : "";
    }
    public static int Main() {
      string line;
      try {
        while ((line = Console.In.ReadLine()) != null) {
          if (line.Length == 0 || line.Length > 8192) continue;
          var res = new Dictionary<string, object>();
          try {
            var req = Json.Deserialize<Dictionary<string, object>>(line);
            res["id"] = req["id"];
            Handle(req, res);
          } catch (Exception e) { res["ok"] = false; res["error"] = e.Message; }
          Write(res);
        }
      } finally {
        // The launcher closed or crashed: never leave a game frozen.
        Pause.ResumeAll();
        Home.Stop();
      }
      return 0;
    }
    static void Handle(Dictionary<string, object> req, Dictionary<string, object> res) {
      string cmd = Str(req, "cmd");
      string path = Str(req, "path");
      res["ok"] = true;
      if (cmd == "ping") return;
      if (cmd == "home") { object on; Home.Set(req.TryGetValue("on", out on) && on is bool && (bool)on); res["xbox"] = Home.XboxAvailable; return; }
      if (cmd == "battery") { res["dualsense"] = Home.Batteries(); return; }
      if (cmd == "unpauseAll") { Pause.ResumeAll(); return; }
      if (cmd == "activate") {
        long hwnd;
        if (!long.TryParse(Str(req, "hwnd"), out hwnd) || hwnd == 0) throw new Exception("Invalid window.");
        res["ok"] = Windows.Activate(new IntPtr(hwnd));
        return;
      }
      if (path.Length == 0) throw new Exception("Missing game path.");
      List<int> pids = Processes.Find(path);
      if (cmd == "status") {
        res["running"] = pids.Count > 0;
        bool paused = Pause.IsPaused(pids);
        res["paused"] = paused;
        string blocker = paused ? null : Pause.Blocker(path, pids);
        res["pauseSupported"] = blocker == null;
        if (blocker != null) res["pauseReason"] = blocker;
        float volume;
        if (Audio.Get(pids, out volume)) res["volume"] = Math.Round(volume, 2);
        Perf.Read(pids, res);
        return;
      }
      if (cmd == "pause") {
        string blocker = Pause.Blocker(path, pids);
        if (blocker != null) { res["ok"] = false; res["error"] = blocker; return; }
        string error = Pause.Suspend(pids);
        if (error != null) { res["ok"] = false; res["error"] = error; }
        return;
      }
      if (cmd == "unpause") { Pause.Resume(pids); return; }
      if (cmd == "volume") {
        double value = Convert.ToDouble(req["value"]);
        if (double.IsNaN(value) || value < 0 || value > 1) throw new Exception("Invalid volume.");
        if (!Audio.Set(pids, (float)value)) { res["ok"] = false; res["error"] = "This game has no audio session on the default output yet."; }
        return;
      }
      if (cmd == "focus") {
        Pause.Resume(pids);
        IntPtr window = Processes.MainWindow(pids);
        if (window == IntPtr.Zero) { res["ok"] = false; res["error"] = "No accessible game window found. Use Alt+Tab."; return; }
        if (!Windows.Activate(window)) { res["ok"] = false; res["error"] = "Windows refused to bring the game forward. Use Alt+Tab."; }
        return;
      }
      throw new Exception("Unknown command.");
    }
  }

  static class Native {
    [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder name, ref uint size);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [StructLayout(LayoutKind.Sequential)] public struct THREADENTRY32 { public uint dwSize; public uint cntUsage; public uint th32ThreadID; public uint th32OwnerProcessID; public int tpBasePri; public int tpDeltaPri; public uint dwFlags; }
    [DllImport("kernel32.dll", SetLastError = true)] public static extern bool Thread32First(IntPtr snap, ref THREADENTRY32 e);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern bool Thread32Next(IntPtr snap, ref THREADENTRY32 e);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr OpenThread(uint access, bool inherit, uint tid);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern uint SuspendThread(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern uint ResumeThread(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [StructLayout(LayoutKind.Sequential)] public struct RAWINPUTDEVICELIST { public IntPtr hDevice; public uint dwType; }
    [DllImport("user32.dll", SetLastError = true)] public static extern uint GetRawInputDeviceList([In, Out] RAWINPUTDEVICELIST[] list, ref uint count, uint size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern uint GetRawInputDeviceInfo(IntPtr device, uint command, StringBuilder data, ref uint size);
    [StructLayout(LayoutKind.Sequential)] public struct XINPUT_STATE_EX { public uint Packet; public ushort Buttons; public byte LeftTrigger; public byte RightTrigger; public short LX; public short LY; public short RX; public short RY; }
    // Ordinal 100 of xinput1_4.dll. It is the only XInput call that reports the Guide button; Microsoft does not document it.
    [DllImport("xinput1_4.dll", EntryPoint = "#100")] public static extern uint XInputGetStateEx(uint index, out XINPUT_STATE_EX state);
  }

  static class Processes {
    public static string ImagePath(int pid) {
      IntPtr h = Native.OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
      if (h == IntPtr.Zero) return null;
      try {
        var sb = new StringBuilder(2048); uint size = (uint)sb.Capacity;
        return Native.QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString() : null;
      } finally { Native.CloseHandle(h); }
    }
    public static List<int> Find(string path) {
      var found = new List<int>();
      string name = Path.GetFileNameWithoutExtension(path);
      foreach (Process p in Process.GetProcessesByName(name)) {
        try {
          string image = ImagePath(p.Id);
          if (image != null && string.Equals(image, path, StringComparison.OrdinalIgnoreCase)) found.Add(p.Id);
        } catch { } finally { p.Dispose(); }
      }
      return found;
    }
    public static IntPtr MainWindow(List<int> pids) {
      foreach (int pid in pids) {
        try { using (Process p = Process.GetProcessById(pid)) { if (p.MainWindowHandle != IntPtr.Zero) return p.MainWindowHandle; } } catch { }
      }
      return IntPtr.Zero;
    }
  }

  static class Windows {
    static bool WaitForeground(IntPtr h) {
      for (int i = 0; i < 15; i++) { if (Native.GetForegroundWindow() == h) return true; Thread.Sleep(20); }
      return false;
    }
    public static bool Activate(IntPtr h) {
      if (!Native.IsWindow(h)) return false;
      if (Native.IsIconic(h)) Native.ShowWindowAsync(h, 9); // SW_RESTORE
      Native.SetForegroundWindow(h);
      if (WaitForeground(h)) return true;
      // Windows only lets a process take the foreground after recent input. A tap of Alt is the usual way to qualify.
      Native.keybd_event(0x12, 0, 0, UIntPtr.Zero);
      Native.keybd_event(0x12, 0, 2, UIntPtr.Zero);
      Native.SetForegroundWindow(h);
      Native.BringWindowToTop(h);
      return WaitForeground(h);
    }
  }

  static class Pause {
    static readonly Dictionary<int, List<IntPtr>> Suspended = new Dictionary<int, List<IntPtr>>();
    static readonly string[] AntiCheatProcesses = { "easyanticheat", "easyanticheat_eos", "eaanticheat.gameservice", "eaanticheat.gameservicelauncher", "beservice", "beservice_x64", "vgc", "vgtray", "faceit", "faceitclient", "faceitservice", "esea", "eseaclient", "pnkbstra", "pnkbstrb", "gamemon", "gamemon64", "gameguard", "sguard64", "sguardsvc64", "ace-tray", "mhyprot2", "hoyokprotect", "xhunter1", "nprotect" };
    static readonly string[] AntiCheatMarkers = { "easyanticheat", "battleye", "eaanticheat", "anticheat", "anti-cheat", "start_protected_game", "vanguard", "xigncode", "gameguard", "nprotect", "mhyprot", "hoyokprotect", "punkbuster", "faceit", "ricochet", "_be.exe" };
    static readonly string[] SystemProcesses = { "explorer", "dwm", "csrss", "winlogon", "services", "lsass", "svchost", "smss", "wininit", "system", "taskmgr", "powershell", "cmd", "conhost", "steam", "steamwebhelper", "epicgameslauncher", "rubix launcher", "electron" };
    static readonly string[] StopFolders = { "common", "games", "program files", "program files (x86)", "steamapps", "users", "windows" };

    public static bool IsPaused(List<int> pids) {
      foreach (int pid in pids) if (Suspended.ContainsKey(pid)) return true;
      return false;
    }
    /// Returns why pausing is refused, or null when it is allowed.
    public static string Blocker(string path, List<int> pids) {
      if (pids.Count == 0) return "The game is not running from its library location.";
      string exe = Path.GetFileNameWithoutExtension(path).ToLowerInvariant();
      if (Array.IndexOf(SystemProcesses, exe) >= 0) return "This program cannot be paused.";
      int self = Process.GetCurrentProcess().Id;
      foreach (int pid in pids) if (pid == self) return "This program cannot be paused.";
      foreach (Process p in Process.GetProcesses()) {
        try { if (Array.IndexOf(AntiCheatProcesses, p.ProcessName.ToLowerInvariant()) >= 0) return "An anti-cheat service is running, so games are not paused."; }
        catch { } finally { p.Dispose(); }
      }
      try {
        DirectoryInfo dir = new FileInfo(path).Directory;
        for (int depth = 0; dir != null && dir.Parent != null && depth < 4; depth++, dir = dir.Parent) {
          if (Array.IndexOf(StopFolders, dir.Name.ToLowerInvariant()) >= 0) break;
          foreach (string entry in Directory.GetFileSystemEntries(dir.FullName)) {
            string name = Path.GetFileName(entry).ToLowerInvariant();
            foreach (string marker in AntiCheatMarkers) if (name.Contains(marker)) return "This game ships with anti-cheat protection, so it is never paused.";
          }
        }
      } catch { return "The game folder could not be checked, so the game is not paused."; }
      return null;
    }
    static void Collect(int pid, List<uint> tids) {
      IntPtr snap = Native.CreateToolhelp32Snapshot(4, 0); // TH32CS_SNAPTHREAD
      if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return;
      try {
        var e = new Native.THREADENTRY32(); e.dwSize = (uint)Marshal.SizeOf(typeof(Native.THREADENTRY32));
        if (!Native.Thread32First(snap, ref e)) return;
        do { if (e.th32OwnerProcessID == (uint)pid && !tids.Contains(e.th32ThreadID)) tids.Add(e.th32ThreadID); } while (Native.Thread32Next(snap, ref e));
      } finally { Native.CloseHandle(snap); }
    }
    public static string Suspend(List<int> pids) {
      foreach (int pid in pids) {
        if (Suspended.ContainsKey(pid)) continue;
        var handles = new List<IntPtr>();
        var done = new List<uint>();
        bool failed = false;
        // Two passes pick up threads the game starts while the first pass runs.
        for (int pass = 0; pass < 2 && !failed; pass++) {
          var tids = new List<uint>();
          Collect(pid, tids);
          foreach (uint tid in tids) {
            if (done.Contains(tid)) continue;
            IntPtr h = Native.OpenThread(0x0002, false, tid); // THREAD_SUSPEND_RESUME
            if (h == IntPtr.Zero) { failed = true; break; }
            if (Native.SuspendThread(h) == 0xFFFFFFFF) { Native.CloseHandle(h); failed = true; break; }
            handles.Add(h); done.Add(tid);
          }
        }
        if (failed || handles.Count == 0) {
          foreach (IntPtr h in handles) { Native.ResumeThread(h); Native.CloseHandle(h); }
          Resume(pids);
          return "Windows did not allow this game to be paused.";
        }
        Suspended[pid] = handles;
      }
      return null;
    }
    static void ResumePid(int pid) {
      List<IntPtr> handles;
      if (!Suspended.TryGetValue(pid, out handles)) return;
      Suspended.Remove(pid);
      foreach (IntPtr h in handles) { Native.ResumeThread(h); Native.CloseHandle(h); }
    }
    public static void Resume(List<int> pids) { foreach (int pid in pids) ResumePid(pid); }
    public static void ResumeAll() { foreach (int pid in new List<int>(Suspended.Keys)) ResumePid(pid); }
  }

  // Core Audio session volume (the same per-app slider as the Windows volume mixer).
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int context, IntPtr activation, [MarshalAs(UnmanagedType.IUnknown)] out object instance); }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 { [PreserveSig] int GetAudioSessionControl(IntPtr session, int flags, out IntPtr control); [PreserveSig] int GetSimpleAudioVolume(IntPtr session, int flags, out IntPtr volume); [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions); }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int count); [PreserveSig] int GetSession(int index, out IAudioSessionControl2 session); }
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName(out IntPtr name);
    [PreserveSig] int SetDisplayName(IntPtr name, ref Guid context);
    [PreserveSig] int GetIconPath(out IntPtr path);
    [PreserveSig] int SetIconPath(IntPtr path, ref Guid context);
    [PreserveSig] int GetGroupingParam(out Guid group);
    [PreserveSig] int SetGroupingParam(ref Guid group, ref Guid context);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr client);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr client);
    [PreserveSig] int GetSessionIdentifier(out IntPtr id);
    [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr id);
    [PreserveSig] int GetProcessId(out uint pid);
  }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume { [PreserveSig] int SetMasterVolume(float level, ref Guid context); [PreserveSig] int GetMasterVolume(out float level); }

  static class Audio {
    static List<ISimpleAudioVolume> Sessions(List<int> pids) {
      var result = new List<ISimpleAudioVolume>();
      if (pids.Count == 0) return result;
      var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
      IMMDevice device;
      if (enumerator.GetDefaultAudioEndpoint(0, 1, out device) != 0 || device == null) return result; // eRender, eMultimedia
      Guid iid = typeof(IAudioSessionManager2).GUID; object instance;
      if (device.Activate(ref iid, 23, IntPtr.Zero, out instance) != 0) return result; // CLSCTX_ALL
      IAudioSessionEnumerator sessions;
      if (((IAudioSessionManager2)instance).GetSessionEnumerator(out sessions) != 0) return result;
      int count; sessions.GetCount(out count);
      for (int i = 0; i < count; i++) {
        IAudioSessionControl2 control; uint pid;
        if (sessions.GetSession(i, out control) != 0 || control == null) continue;
        if (control.GetProcessId(out pid) == 0 && pids.Contains((int)pid)) result.Add((ISimpleAudioVolume)control);
      }
      return result;
    }
    public static bool Get(List<int> pids, out float level) {
      level = 0;
      try { foreach (ISimpleAudioVolume v in Sessions(pids)) if (v.GetMasterVolume(out level) == 0) return true; } catch { }
      return false;
    }
    public static bool Set(List<int> pids, float level) {
      bool any = false; Guid context = Guid.Empty;
      try { foreach (ISimpleAudioVolume v in Sessions(pids)) if (v.SetMasterVolume(level, ref context) == 0) any = true; } catch { }
      return any;
    }
  }

  // GPU load and video memory come from the Windows "GPU Engine" and "GPU Process Memory" performance counters.
  static class Perf {
    static readonly Dictionary<string, PerformanceCounter> Engines = new Dictionary<string, PerformanceCounter>();
    public static void Read(List<int> pids, Dictionary<string, object> res) {
      if (pids.Count == 0) return;
      try {
        string[] names = new PerformanceCounterCategory("GPU Engine").GetInstanceNames();
        float sum = 0; bool any = false, primed = true;
        foreach (string name in names) {
          if (!name.EndsWith("engtype_3D") || !Owned(name, pids)) continue;
          PerformanceCounter counter;
          if (!Engines.TryGetValue(name, out counter)) {
            counter = new PerformanceCounter("GPU Engine", "Utilization Percentage", name, true);
            Engines[name] = counter; counter.NextValue(); primed = false; // the first sample is always zero
          } else sum += counter.NextValue();
          any = true;
        }
        foreach (string key in new List<string>(Engines.Keys)) if (Array.IndexOf(names, key) < 0) { Engines[key].Dispose(); Engines.Remove(key); }
        if (any && primed) res["gpu"] = Math.Round(Math.Min(100f, sum), 1);
      } catch { }
      try {
        long bytes = 0; bool any = false;
        foreach (string name in new PerformanceCounterCategory("GPU Process Memory").GetInstanceNames()) {
          if (!Owned(name, pids)) continue;
          using (var counter = new PerformanceCounter("GPU Process Memory", "Dedicated Usage", name, true)) { bytes += counter.RawValue; any = true; }
        }
        if (any) res["vram"] = bytes;
      } catch { }
    }
    static bool Owned(string instance, List<int> pids) {
      foreach (int pid in pids) if (instance.StartsWith("pid_" + pid + "_")) return true;
      return false;
    }
  }

  // Home / Guide button. Xbox pads are polled through XInput; DualSense pads are read as plain HID reports.
  static class Home {
    static volatile bool running;
    static long lastEmit;
    static readonly object Sync = new object();
    static readonly Dictionary<string, int[]> Battery = new Dictionary<string, int[]>(); // path -> { percent, charging, bluetooth }
    static readonly HashSet<string> Open = new HashSet<string>();
    public static bool XboxAvailable = true;

    public static void Set(bool on) {
      if (on == running) return;
      running = on;
      if (!on) return;
      Start(XboxLoop); Start(DualSenseLoop);
    }
    public static void Stop() { running = false; }
    static void Start(ThreadStart body) { var t = new Thread(body); t.IsBackground = true; t.Start(); }
    static void Pressed(string source) {
      long now = DateTime.UtcNow.Ticks / TimeSpan.TicksPerMillisecond;
      lock (Sync) { if (now - lastEmit < 400) return; lastEmit = now; }
      Host.Emit("home", source);
    }
    static void XboxLoop() {
      var down = new bool[4];
      try {
        while (running) {
          for (uint i = 0; i < 4; i++) {
            Native.XINPUT_STATE_EX state;
            bool guide = Native.XInputGetStateEx(i, out state) == 0 && (state.Buttons & 0x0400) != 0;
            if (guide && !down[i]) Pressed("xbox");
            down[i] = guide;
          }
          Thread.Sleep(40);
        }
      } catch { XboxAvailable = false; } // older Windows without xinput1_4 or the export
    }
    static bool IsDualSense(string path) {
      string p = path.ToLowerInvariant();
      bool sony = p.Contains("vid_054c") || p.Contains("vid&0002054c");
      bool model = p.Contains("pid_0ce6") || p.Contains("pid&0ce6") || p.Contains("pid_0df2") || p.Contains("pid&0df2");
      return sony && model;
    }
    static void DualSenseLoop() {
      while (running) {
        try {
          uint count = 0; uint size = (uint)Marshal.SizeOf(typeof(Native.RAWINPUTDEVICELIST));
          Native.GetRawInputDeviceList(null, ref count, size);
          if (count > 0 && count < 512) {
            var list = new Native.RAWINPUTDEVICELIST[count];
            uint got = Native.GetRawInputDeviceList(list, ref count, size);
            for (int i = 0; got != 0xFFFFFFFF && i < got; i++) {
              if (list[i].dwType != 2) continue; // RIM_TYPEHID
              uint length = 0;
              Native.GetRawInputDeviceInfo(list[i].hDevice, 0x20000007, null, ref length); // RIDI_DEVICENAME
              if (length == 0 || length > 1024) continue;
              var sb = new StringBuilder((int)length + 1);
              Native.GetRawInputDeviceInfo(list[i].hDevice, 0x20000007, sb, ref length);
              string path = sb.ToString();
              if (!IsDualSense(path)) continue;
              lock (Sync) { if (!Open.Add(path)) continue; }
              string captured = path;
              Start(delegate { Reader(captured); });
            }
          }
        } catch { }
        for (int i = 0; i < 30 && running; i++) Thread.Sleep(100);
      }
    }
    public static void Parse(byte[] b, int n, bool bluetooth, out bool ps, out int battery) {
      ps = false; battery = -1;
      if (n < 10) return;
      if (bluetooth && b[0] == 0x31 && n >= 55) { ps = (b[11] & 1) != 0; battery = b[54]; }
      else if (bluetooth && b[0] == 0x01) ps = (b[7] & 1) != 0;       // short Bluetooth report
      else if (!bluetooth && b[0] == 0x01 && n >= 54) { ps = (b[10] & 1) != 0; battery = b[53]; }
    }
    static void Reader(string path) {
      bool bluetooth = path.ToLowerInvariant().Contains("00001124-0000-1000-8000-00805f9b34fb");
      try {
        using (SafeFileHandle handle = Native.CreateFile(path, 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
          if (handle.IsInvalid) return;
          using (var stream = new FileStream(handle, FileAccess.Read, 1, false)) {
            var buffer = new byte[512]; bool down = false;
            while (running) {
              int n = stream.Read(buffer, 0, buffer.Length);
              if (n <= 0) break;
              bool ps; int battery;
              Parse(buffer, n, bluetooth, out ps, out battery);
              if (ps && !down) Pressed("dualsense");
              down = ps;
              if (battery >= 0) lock (Sync) { Battery[path] = new int[] { Math.Min(10, battery & 0x0F) * 10, (battery >> 4) == 1 || (battery >> 4) == 2 ? 1 : 0, bluetooth ? 1 : 0 }; }
            }
          }
        }
      } catch { } finally { lock (Sync) { Open.Remove(path); Battery.Remove(path); } }
    }
    public static List<Dictionary<string, object>> Batteries() {
      var list = new List<Dictionary<string, object>>();
      lock (Sync) {
        foreach (int[] b in Battery.Values) {
          var d = new Dictionary<string, object>();
          d["percent"] = b[0]; d["charging"] = b[1] == 1; d["bluetooth"] = b[2] == 1;
          list.Add(d);
        }
      }
      return list;
    }
  }
}
