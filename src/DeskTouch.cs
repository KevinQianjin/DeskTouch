using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly: System.Reflection.AssemblyTitle("DeskTouch")]
[assembly: System.Reflection.AssemblyVersion("5.0.0.0")]
[assembly: System.Reflection.AssemblyProduct("DeskTouch")]

// Compile with the 64-bit .NET Framework compiler. No local HTTP server.
sealed partial class DeskTouch : Form
{
    const string Origin = "https://desktouch.example";
    const string Entry = Origin + "/index.html";
    readonly WebView2 view = new WebView2();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window,int key,ref int data,int size);

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        if (SystemInformation.HighContrast) return;
        int dark=1, caption=0x38190f, fore=0xffffff;
        DwmSetWindowAttribute(Handle,20,ref dark,4);
        DwmSetWindowAttribute(Handle,35,ref caption,4);
        DwmSetWindowAttribute(Handle,36,ref fore,4);
    }

    [STAThread]
    static void Main(string[] args)
    {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
#if !VERIFY
        if(args.Length==1&&args[0]=="--ime-test"){
            bool first;
            using(var gate=new System.Threading.Mutex(false,@"Local\DeskTouch500-Hanzi",out first)){
                if(first){
                    string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch500","ime-scores.json");
                    Application.Run(new ImeTrial(data));
                }else MessageBox.Show("中文对照已打开，请切换到现有窗口。","DeskTouch 5.0");
            }
            return;
        }
#endif
        Application.Run(new DeskTouch());
    }

    DeskTouch()
    {
        Text = "DeskTouch 5.0   ·   纸键盘";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        var area = Screen.PrimaryScreen.WorkingArea;
        using (var g = CreateGraphics()) {
            float scale = g.DpiX / 96f;
            Size = new Size(Math.Min((int)(1320*scale),area.Width-30),Math.Min((int)(865*scale),area.Height-30));
        }
        MinimumSize = new Size(660,490);
#if VERIFY
        ShowInTaskbar = false;
        Opacity = 0;
#endif
        BackColor = Color.FromArgb(7,20,50);
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = BackColor;
        view.AllowExternalDrop = false;
        Controls.Add(view);
        FormClosing += (s, e) => { StopOutput(null); StopGpuSidecar(); CancelCloud(); sessionKey=null; };
        SetupOutput();
        Shown += Open;
    }

    async void Open(object sender, EventArgs args)
    {
        try {
            string folder = Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app");
#if VERIFY
            HostChecks.Check();
#endif
            if (!File.Exists(Path.Combine(folder,"index.html")) ||
                !File.Exists(Path.Combine(folder,"vendor","hand_landmarker.task")))
                throw new FileNotFoundException("請先解壓整個 DeskTouch 資料夾，並保留 app 子目錄。");
            string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch500","WebView500");
#if VERIFY
            data = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "verification-profile");
#endif
            view.CreationProperties = new CoreWebView2CreationProperties {
                UserDataFolder = data, IsInPrivateModeEnabled = true
            };
            await view.EnsureCoreWebView2Async();
            CoreWebView2 w = view.CoreWebView2;
            w.Settings.AreDefaultContextMenusEnabled = false;
            w.Settings.AreDevToolsEnabled = false;
            w.Settings.AreBrowserAcceleratorKeysEnabled = false;
            w.Settings.IsStatusBarEnabled = false;
            w.Settings.IsPasswordAutosaveEnabled = false;
            w.Settings.IsGeneralAutofillEnabled = false;
            w.Settings.IsZoomControlEnabled = false;
            w.NavigationStarting += (s, e) => { if (e.Uri != Entry) e.Cancel = true; };
            w.NewWindowRequested += (s,e) => { e.Handled = true; };
            w.DownloadStarting += (s,e) => { e.Cancel = true; };
            w.SetVirtualHostNameToFolderMapping("desktouch.example",folder,CoreWebView2HostResourceAccessKind.Deny);
            w.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            w.WebResourceRequested += (s,e) => {
                if (!e.Request.Uri.StartsWith(Origin + "/",StringComparison.OrdinalIgnoreCase))
                    e.Response = w.Environment.CreateWebResourceResponse(null,403,"Offline","");
            };
            // Private local origin only. List devices by name without starting a default camera.
            // Capture is requested by the Start button with an exact deviceId. Never pregrant audio.
            w.PermissionRequested += (s,e) => {
                e.SavesInProfile = false;
                bool local = w.Source == Entry && (e.Uri == Entry || e.Uri == Origin || e.Uri == Origin + "/");
                e.State = CoreWebView2PermissionState.Deny;
                if (!local) return;
#if !VERIFY
                if (e.PermissionKind == CoreWebView2PermissionKind.Camera)
                    e.State = CoreWebView2PermissionState.Allow;
                if (e.PermissionKind == CoreWebView2PermissionKind.Microphone)
                    e.State = e.IsUserInitiated ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Default;
#endif
            };
#if !VERIFY
            await w.Profile.SetPermissionStateAsync(CoreWebView2PermissionKind.Camera,Origin,CoreWebView2PermissionState.Allow);
#endif
            // Separate layout and opt-in coordinate logs. Never persist GPU packets.
            var saved = Path.Combine(Path.GetDirectoryName(data),"layout-v500.json");
            var logDir = Path.Combine(Path.GetDirectoryName(data),"logs");
            var noImport = Path.Combine(Path.GetDirectoryName(data),"legacy-skip.flag");
#if VERIFY
            var v410 = Path.Combine(Path.GetDirectoryName(data),"saved-v410.json");
            var v400 = Path.Combine(Path.GetDirectoryName(data),"saved-v400.json");
            var v300 = Path.Combine(Path.GetDirectoryName(data),"saved-v300.json");
            var v200 = Path.Combine(Path.GetDirectoryName(data),"saved-v200.json");
            var prior = Path.Combine(Path.GetDirectoryName(data), "legacy-fixture.json");
            var previous = Path.Combine(Path.GetDirectoryName(data), "saved-v90.json");
            var last = Path.Combine(Path.GetDirectoryName(data), "saved-v91.json");
            var latest = Path.Combine(Path.GetDirectoryName(data), "saved-v92.json");
            var v100 = Path.Combine(Path.GetDirectoryName(data), "saved-v100.json");
            var v110 = Path.Combine(Path.GetDirectoryName(data), "saved-v110.json");
            var v120 = Path.Combine(Path.GetDirectoryName(data), "saved-v120.json");
#else
            var v410 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch410","layout-v410.json");
            var v400 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch400","layout-v400.json");
            var v300 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch300","layout-v300.json");
            var v200 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch200","layout-v200.json");
            var prior = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch086","layout-v86.json");
            var previous = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch090","layout-v90.json");
            var last = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch091","layout-v90.json");
            var latest = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch092","layout-v90.json");
            var v100 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch100","layout-v100.json");
            var v110 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch110","layout-v110.json");
            var v120 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskTouch120","layout-v120.json");
#endif
            bool legacy90 = File.Exists(previous), legacy91 = File.Exists(last), legacy92 = File.Exists(latest), legacy100 = File.Exists(v100), legacy110 = File.Exists(v110), legacy120 = File.Exists(v120);
            if (legacy90) prior = previous;
            if (legacy91) prior = last;
            if (legacy92) prior = latest;
            if (legacy100) prior = v100;
            if (legacy110) prior = v110;
            if (legacy120) prior = v120;
            w.WebMessageReceived += (s,e) => {
                if (e.Source != Entry || w.Source != Entry) return;
                try {
                    var message = e.TryGetWebMessageAsString();
                    if (String.IsNullOrEmpty(message) || HandleService(message)) return;
                    if (message.StartsWith("log:write:")) {
                        string json = message.Substring("log:write:".Length);
                        if (!json.StartsWith("{\"v\":500,\"kind\":\"trial-log\",") || json.Length > 33554432) throw new InvalidDataException();
                        Directory.CreateDirectory(logDir);
                        string name = "trial-" + DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + ".json";
                        string target = Path.Combine(logDir, name);
                        string staged = target + ".tmp";
                        File.WriteAllText(staged, json);
                        if (File.Exists(target)) File.Replace(staged, target, null);
                        else File.Move(staged, target);
                        w.PostWebMessageAsString("log:saved:" + name);
                        return;
                    }
                    if (message == "profile:import") {
                        if (!File.Exists(prior) || new FileInfo(prior).Length > 48000) throw new InvalidDataException();
                        w.PostWebMessageAsString("profile:imported:" + File.ReadAllText(prior));
                    } else if (message == "profile:read") {
                        if (File.Exists(prior)) w.PostWebMessageAsString(legacy120 ? "profile:legacy120" : legacy110 ? "profile:legacy110" : legacy100 ? "profile:legacy100" : legacy92 ? "profile:legacy92" : legacy91 ? "profile:legacy91" : legacy90 ? "profile:legacy90" : "profile:legacy");
                        string readPath = File.Exists(saved) ? saved : File.Exists(noImport) ? null : File.Exists(v410) ? v410 : File.Exists(v400) ? v400 : File.Exists(v300) ? v300 : v200;
                        if (!File.Exists(readPath)) { w.PostWebMessageAsString("profile:empty"); return; }
                        if (new FileInfo(readPath).Length > 1048576) throw new InvalidDataException();
                        w.PostWebMessageAsString("profile:data:" + File.ReadAllText(readPath));
                    } else if (message.StartsWith("profile:write:")) {
                        string json = message.Substring("profile:write:".Length);
                        if (!json.StartsWith("{\"v\":500,") || json.Length > 1048576) throw new InvalidDataException();
                        string staged = saved + ".tmp";
                        File.WriteAllText(staged,json);
                        if (File.Exists(saved)) File.Replace(staged,saved,null);
                        else File.Move(staged,saved);
                        w.PostWebMessageAsString("profile:stored");
                    } else if (message == "profile:forget") {
                        File.WriteAllText(noImport, "skipped");
                        if(File.Exists(saved)) File.Delete(saved);
                        w.PostWebMessageAsString("profile:removed");
                    }
                } catch(Exception) {
                    var msg = e.TryGetWebMessageAsString();
                    w.PostWebMessageAsString(msg != null && msg.StartsWith("log:") ? "log:failed" : "profile:failed");
                }
            };
#if VERIFY
            w.WebMessageReceived += (s,e) => {
                var message = e.TryGetWebMessageAsString();
                if (message.StartsWith("log:") || message.StartsWith("profile:") || message.StartsWith("gpu:") || message.StartsWith("cloud:") || message.StartsWith("output:")) return;
                File.AppendAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"verification.txt"),message + Environment.NewLine);
                if (message.StartsWith("done") || message.StartsWith("error")) BeginInvoke((Action)Close);
            };
            var timer = new System.Windows.Forms.Timer { Interval = 80000 };
            timer.Tick += (s,e) => { timer.Stop(); Close(); };
            timer.Start();
#endif
            w.Navigate(Entry);
        } catch (Exception ex) {
#if VERIFY
            File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"verification.txt"),ex.ToString());
#else
            MessageBox.Show("請確認已安裝 Microsoft Edge WebView2 Runtime，並保留完整程式資料夾。\r\n\r\n" + ex.Message,
                            "DeskTouch 無法啟動",MessageBoxButtons.OK,MessageBoxIcon.Error);
#endif
            Close();
        }
    }
}
