using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyTitle("忍者之夜")]
[assembly: AssemblyProduct("Ninja Night")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyCopyright("Copyright (c) 2026 fortunateller")]

internal static class Launcher
{
    private static readonly string DataRoot = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NinjaNight");

    private static string InstallRuntime()
    {
        string root = Path.Combine(DataRoot, "runtime", Payload.Id);
        if (File.Exists(Path.Combine(root, "node.exe")) &&
            File.Exists(Path.Combine(root, "dist", "server.mjs")) &&
            File.Exists(Path.Combine(root, "apps", "web", "dist", "index.html")))
            return root;

        // Publish a complete runtime atomically, even if the user opens two copies at once.
        string stage = root + "." + Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(stage);
        try
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("NinjaNight.runtime.zip"))
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
                zip.ExtractToDirectory(stage);
            try { Directory.Move(stage, root); }
            catch (IOException)
            {
                if (!File.Exists(Path.Combine(root, "node.exe"))) throw;
            }
        }
        finally
        {
            if (Directory.Exists(stage)) Directory.Delete(stage, true);
        }
        return root;
    }

    private static Process StartServer(string root)
    {
        var info = new ProcessStartInfo(Path.Combine(root, "node.exe"), "dist/server.mjs --windows-launcher");
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.WorkingDirectory = root;
        info.RedirectStandardInput = true;
        info.RedirectStandardOutput = true;
        info.RedirectStandardError = true;
        info.StandardOutputEncoding = Encoding.UTF8;
        info.StandardErrorEncoding = Encoding.UTF8;
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables.Remove("NODE_PATH");
        info.EnvironmentVariables["NINJA_WEB_DIR"] = Path.Combine(root, "apps", "web", "dist");
        if (String.IsNullOrEmpty(info.EnvironmentVariables["NINJA_DATA_FILE"]))
            info.EnvironmentVariables["NINJA_DATA_FILE"] = Path.Combine(DataRoot, "data", "ninja-night.sqlite");
        return Process.Start(info);
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool headless = Array.IndexOf(args, "--headless") >= 0;
        try
        {
            using (var server = StartServer(InstallRuntime()))
            {
                try
                {
                    var error = server.StandardError.ReadToEndAsync();
                    string ready = server.StandardOutput.ReadLine();
                    if (String.IsNullOrEmpty(ready))
                    {
                        string message = error.GetAwaiter().GetResult();
                        if (message.Contains("EADDRINUSE"))
                            throw new InvalidOperationException("端口已被占用。请先关闭正在运行的游戏服务，或设置其他 PORT 端口。");
                        throw new InvalidOperationException(message);
                    }
                    if (headless)
                    {
                        Console.WriteLine(ready);
                        Console.ReadLine();
                    }
                    else
                    {
                        Application.EnableVisualStyles();
                        Application.SetCompatibleTextRenderingDefault(false);
                        using (var window = new GameWindow(ready.Split(' '), server))
                            Application.Run(window);
                    }
                }
                finally
                {
                    server.StandardInput.Close();
                    if (!server.WaitForExit(5000)) server.Kill();
                }
                return server.ExitCode;
            }
        }
        catch (Exception ex)
        {
            if (headless) Console.Error.WriteLine(ex);
            else MessageBox.Show(ex.Message, "忍者之夜 · 启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}

internal sealed class GameWindow : Form
{
    private readonly ComboBox links = new ComboBox();
    private readonly Label status = new Label();
    private readonly Timer monitor = new Timer();
    private readonly Color gold = Color.FromArgb(224, 181, 117);
    private readonly Color paper = Color.FromArgb(241, 231, 212);

    public GameWindow(string[] addresses, Process server)
    {
        Text = "忍者之夜";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(470, 292);
        BackColor = Color.FromArgb(16, 29, 36);
        ForeColor = paper;
        Font = new Font("Microsoft YaHei UI", 10F);

        var title = AddLabel("忍者之夜", 22, 15, 410, 44);
        title.Font = new Font(Font.FontFamily, 19F, FontStyle.Bold);
        status = AddLabel("联机服务已启动 · 4–11 人", 25, 62, 420, 26);
        status.ForeColor = gold;
        AddLabel("本机地址  " + addresses[0], 25, 95, 420, 28);
        AddLabel("局域网地址", 25, 132, 420, 25);
        links.SetBounds(25, 162, 265, 31);
        links.DropDownStyle = ComboBoxStyle.DropDownList;
        links.Items.AddRange(addresses);
        links.SelectedIndex = addresses.Length > 1 ? 1 : 0;
        Controls.Add(links);
        Button copy = AddButton("复制地址", 303, 159, 141);
        copy.Click += delegate {
            try { Clipboard.SetText(links.Text); status.Text = "地址已复制，请发给同一局域网的朋友。"; }
            catch (Exception) { status.Text = "复制失败，请手动输入上方地址。"; }
        };
        Button open = AddButton("打开游戏", 25, 220, 265);
        open.BackColor = gold;
        open.ForeColor = BackColor;
        open.Click += delegate { OpenGame(addresses[0]); };
        AddButton("停止服务", 303, 220, 141).Click += delegate { Close(); };
        Shown += delegate { OpenGame(addresses[0]); };
        monitor.Interval = 1000;
        monitor.Tick += delegate {
            if (server.HasExited)
            {
                monitor.Stop();
                status.Text = "联机服务已停止，请重新启动游戏。";
                open.Enabled = false;
                copy.Enabled = false;
            }
        };
        monitor.Start();
        FormClosed += delegate { monitor.Dispose(); };
    }

    private void OpenGame(string address)
    {
        try { Process.Start(new ProcessStartInfo(address) { UseShellExecute = true }); }
        catch (Exception) { status.Text = "请在浏览器中手动打开本机地址。"; }
    }

    private Label AddLabel(string text, int x, int y, int width, int height)
    {
        var label = new Label { Text = text };
        label.SetBounds(x, y, width, height);
        Controls.Add(label);
        return label;
    }

    private Button AddButton(string text, int x, int y, int width)
    {
        var button = new Button { Text = text, FlatStyle = FlatStyle.Flat };
        button.SetBounds(x, y, width, 40);
        button.FlatAppearance.BorderColor = Color.FromArgb(91, 111, 115);
        Controls.Add(button);
        return button;
    }
}
