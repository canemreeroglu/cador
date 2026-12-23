// CADOR — ekrani okuyan, fareyi ve klavyeyi kullanan Windows yardimcisi.
//
// Open Ultron'dan uyarlanmistir (src/ultron/server/desktop_control.py ve
// pilot_mode.py, Copyright 2026 Nitish, Apache License 2.0;
// https://github.com/codeWithNitish01/OpenUltron). Degisiklikler: Python'dan
// C#'a cevrildi, onay karari Node tarafina (pilot.mjs) tasindi, tiklanacak
// noktanin gercekten hedef pencereye ait oldugu ve yazarken odagin kaymadigi
// denetleniyor. Lisans metni: licenses/OpenUltron-LICENSE.txt
//
// Her satirda bir JSON istegi okur, bir JSON yaniti yazar. "stop" istegi
// sirayi beklemeden islenir. Node kapaninca (stdin biter) kendisi de kapanir.
// Windows PowerShell 5.1 derler: C# 5 sozdizimi.

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

namespace CadorPilot
{
    static class Win
    {
        public delegate bool EnumProc(IntPtr h, IntPtr l);
        [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
        [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
        [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
        [StructLayout(LayoutKind.Explicit)] public struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
        [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION u; }

        [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
        [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
        [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
        [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool on);
        [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
        [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
        [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
        [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
        [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
        [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, INPUT[] i, int size);
        [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
        [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
        [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
        [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
    }

    class El { public string n, t, v; public int x, y, w, h; public bool p; }

    /// <summary>Farenin yaninda ne yaptigini yazan, tiklamayi gecirmeyen kucuk etiket.</summary>
    class Overlay : Form
    {
        string label = "";
        public Overlay()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            TopMost = true;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.Magenta;
            TransparencyKey = Color.Magenta;
            Size = new Size(420, 64);
            DoubleBuffered = true;
            Text = "CadorPilot";
        }
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams c = base.CreateParams;
                c.ExStyle |= 0x20 | 0x80 | 0x08000000 | 0x80000; // TRANSPARENT, TOOLWINDOW, NOACTIVATE, LAYERED
                return c;
            }
        }
        public void Put(int x, int y, string s)
        {
            Location = new Point(x - 32, y - 32);
            if (label != s) { label = s; Invalidate(); }
            if (!Visible) Show();
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            using (Pen p = new Pen(Color.FromArgb(0, 200, 230), 3)) e.Graphics.DrawEllipse(p, 14, 14, 36, 36);
            if (label.Length == 0) return;
            using (Font f = new Font("Segoe UI", 13, FontStyle.Bold, GraphicsUnit.Pixel))
            {
                SizeF s = e.Graphics.MeasureString(label, f, 340);
                e.Graphics.FillRectangle(Brushes.Black, 58, 20, s.Width + 12, 24);
                using (Brush b = new SolidBrush(Color.FromArgb(120, 240, 255))) e.Graphics.DrawString(label, f, b, new RectangleF(64, 23, 344, 20));
            }
        }
    }

    public static class Program
    {
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };
        static readonly BlockingCollection<Dictionary<string, object>> Queue = new BlockingCollection<Dictionary<string, object>>();
        static StreamWriter output;
        static volatile string why = "";      // doluysa: neden durduruldu
        static volatile bool running = false; // bir is suruyor: Esc ve fare izlenir
        static long quietUntil = 0;           // kendi bastigimiz Esc sayilmaz
        static Win.POINT? mark = null;        // son hareketimizin fareyi biraktigi yer
        static Overlay overlay;
        static string note = "";
        static readonly HashSet<string> OwnTitles = new HashSet<string> { "C.A.D.O.R.", "CadorPilot" };

        static long Now() { return Stopwatch.GetTimestamp() * 1000 / Stopwatch.Frequency; }

        public static void Main()
        {
            IntPtr perMonitorV2 = new IntPtr(-4);
            try { Win.SetProcessDpiAwarenessContext(perMonitorV2); } catch { }
            output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
            StreamReader input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));

            Thread ui = new Thread(delegate()
            {
                try { Win.SetThreadDpiAwarenessContext(perMonitorV2); } catch { }
                overlay = new Overlay();
                IntPtr force = overlay.Handle;
                Application.Run();
            });
            ui.SetApartmentState(ApartmentState.STA); ui.IsBackground = true; ui.Start();

            Thread esc = new Thread(WatchEsc); esc.IsBackground = true; esc.Start();

            Thread worker = new Thread(delegate()
            {
                try { Win.SetThreadDpiAwarenessContext(perMonitorV2); } catch { }
                foreach (Dictionary<string, object> r in Queue.GetConsumingEnumerable())
                {
                    Dictionary<string, object> a;
                    try { a = Handle(r); }
                    catch (Exception ex) { a = Bad(ex.Message); }
                    a["id"] = r.ContainsKey("id") ? r["id"] : null;
                    if (why.Length > 0) a["stopped"] = why;
                    string line = Json.Serialize(a);
                    lock (output) output.WriteLine(line);
                }
            });
            worker.SetApartmentState(ApartmentState.MTA); worker.IsBackground = true; worker.Start();

            lock (output) output.WriteLine("{\"ready\":true}");
            string l;
            while ((l = input.ReadLine()) != null)
            {
                if (l.Trim().Length == 0) continue;
                Dictionary<string, object> r;
                try { r = Json.Deserialize<Dictionary<string, object>>(l); } catch { continue; }
                if (Str(r, "op") == "stop") { if (running) why = "Durduruldu."; continue; }
                Queue.Add(r);
            }
            Environment.Exit(0);
        }

        static void WatchEsc()
        {
            long last = -10000; bool was = false;
            while (true)
            {
                Thread.Sleep(25);
                bool down = (Win.GetAsyncKeyState(0x1B) & 0x8001) != 0;
                if (!running) { was = down; last = -10000; continue; }
                long now = Now();
                if (down && !was && now > Interlocked.Read(ref quietUntil))
                {
                    if (now - last < 1000) why = "Esc'e iki kez basıldı, durdum.";
                    last = now;
                }
                was = down;
            }
        }

        // --- istekler -----------------------------------------------------------

        static string Str(Dictionary<string, object> r, string k) { object v; return r.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }
        static int Int(Dictionary<string, object> r, string k) { object v; return r.TryGetValue(k, out v) && v != null ? Convert.ToInt32(v) : 0; }
        static bool Bool(Dictionary<string, object> r, string k) { object v; return r.TryGetValue(k, out v) && v is bool && (bool)v; }
        static IntPtr Hwnd(Dictionary<string, object> r) { object v; return r.TryGetValue("hwnd", out v) && v != null ? new IntPtr(Convert.ToInt64(v)) : IntPtr.Zero; }
        static Dictionary<string, object> Ok() { return new Dictionary<string, object> { { "ok", true } }; }
        static Dictionary<string, object> Bad(string s) { return new Dictionary<string, object> { { "ok", false }, { "error", s } }; }

        static Dictionary<string, object> Handle(Dictionary<string, object> r)
        {
            string op = Str(r, "op");
            if (op == "begin") { why = ""; mark = null; running = true; note = ""; return Ok(); }
            if (op == "end") { running = false; Hide(); Dictionary<string, object> d = Ok(); return d; }
            if (op == "find") return Info(Find(Str(r, "app"), Str(r, "exe"), Bool(r, "strict")));
            if (op == "front") return Info(Front());
            if (op == "look") return Look(Hwnd(r), Bool(r, "unnamed"));
            if (op == "focused") return Focused();
            if (op == "shot") return Shot(Hwnd(r), r);

            // Buradan sonrasi gercek girdi.
            if (why.Length > 0 || UserMoved()) return Bad(why);
            IntPtr h = Hwnd(r);
            note = Str(r, "label");
            Dictionary<string, object> a;
            if (op == "click") a = Click(h, Int(r, "x"), Int(r, "y"), Bool(r, "double"), Bool(r, "right"));
            else if (op == "scroll") a = Scroll(h, Int(r, "x"), Int(r, "y"), Int(r, "clicks"));
            else if (op == "keys") a = Keys(h, Str(r, "keys"));
            else if (op == "type") a = TypeText(h, Str(r, "text"), Str(r, "newline"));
            else return Bad("Bilinmeyen istek: " + op);
            Win.POINT p; Win.GetCursorPos(out p); mark = p;
            return a;
        }

        static bool UserMoved()
        {
            if (mark == null) return false;
            Win.POINT p; Win.GetCursorPos(out p);
            if (Math.Abs(p.X - mark.Value.X) + Math.Abs(p.Y - mark.Value.Y) <= 40) return false;
            why = "Fareyi siz oynattınız, durdum.";
            return true;
        }

        // --- pencereler ---------------------------------------------------------

        static string Title(IntPtr h) { StringBuilder s = new StringBuilder(512); Win.GetWindowText(h, s, 512); return s.ToString(); }
        static string Class(IntPtr h) { StringBuilder s = new StringBuilder(256); Win.GetClassName(h, s, 256); return s.ToString(); }
        static uint Pid(IntPtr h) { uint p; Win.GetWindowThreadProcessId(h, out p); return p; }
        static string Exe(IntPtr h) { try { using (Process p = Process.GetProcessById((int)Pid(h))) return p.ProcessName.ToLowerInvariant(); } catch { return ""; } }
        static bool Ours(IntPtr h) { return OwnTitles.Contains(Title(h)) || Pid(h) == (uint)Process.GetCurrentProcess().Id; }
        static bool Cloaked(IntPtr h) { int v; return Win.DwmGetWindowAttribute(h, 14, out v, 4) == 0 && v != 0; }

        /// <summary>Kullanicinin pencereleri, ondeki once. Cador'un kendisi haric.</summary>
        static List<IntPtr> Windows()
        {
            List<IntPtr> found = new List<IntPtr>();
            Win.EnumWindows(delegate(IntPtr h, IntPtr l)
            {
                if (Win.IsWindowVisible(h) && Title(h).Length > 0 && (Win.GetWindowLong(h, -20) & 0x80) == 0
                    && !Cloaked(h) && !Ours(h) && Class(h) != "Progman") found.Add(h);
                return true;
            }, IntPtr.Zero);
            return found;
        }

        static IntPtr Front()
        {
            IntPtr fg = Win.GetForegroundWindow();
            if (fg != IntPtr.Zero && !Ours(fg) && Title(fg).Length > 0 && Class(fg) != "Progman") return fg;
            foreach (IntPtr h in Windows()) if (!Win.IsIconic(h)) return h;
            return IntPtr.Zero;
        }

        /// <summary>
        /// Program kendisi, adini yalnizca basliginda gecirenden ustundur: "hesap makinesi"
        /// aramasi yapilmis bir sekme Hesap Makinesi degildir.
        /// </summary>
        static IntPtr Find(string app, string exe, bool strict)
        {
            string want = app.Trim().ToLowerInvariant(), alias = exe.Trim().ToLowerInvariant();
            if (want.Length == 0) return Front();
            IntPtr best = IntPtr.Zero; int top = strict ? 1 : 0;
            foreach (IntPtr h in Windows())
            {
                string t = Title(h).ToLowerInvariant(), e = Exe(h);
                bool hit = alias.Length > 0 ? e == alias || e.Contains(alias) : e == want;
                int rank = hit && t.Contains(want) ? 4 : t == want ? 3 : hit ? 2 : t.Contains(want) ? 1 : 0;
                if (rank > top) { top = rank; best = h; }
            }
            return best;
        }

        static Dictionary<string, object> Info(IntPtr h)
        {
            if (h == IntPtr.Zero) return Bad("pencere yok");
            Dictionary<string, object> d = Ok();
            d["hwnd"] = h.ToInt64(); d["title"] = Title(h); d["exe"] = Exe(h); d["cls"] = Class(h); d["pid"] = (long)Pid(h);
            return d;
        }

        static bool Focus(IntPtr h)
        {
            if (Win.IsIconic(h)) Win.ShowWindow(h, 9);
            IntPtr fg = Win.GetForegroundWindow();
            if (fg == h) return true;
            // On plandaki is parcacigina bir an baglanmak, Windows'un odak kuralini karsilar.
            uint me = Win.GetCurrentThreadId(), x;
            uint a = Win.GetWindowThreadProcessId(fg, out x), b = Win.GetWindowThreadProcessId(h, out x);
            if (a != me && a != 0) Win.AttachThreadInput(me, a, true);
            if (b != me && b != a) Win.AttachThreadInput(me, b, true);
            try { Win.BringWindowToTop(h); Win.SetForegroundWindow(h); }
            finally
            {
                if (a != me && a != 0) Win.AttachThreadInput(me, a, false);
                if (b != me && b != a) Win.AttachThreadInput(me, b, false);
            }
            Thread.Sleep(150);
            if (Win.GetForegroundWindow() != h)
            {
                Key(0x12, false); Key(0x12, true);
                Win.SetForegroundWindow(h);
                Thread.Sleep(150);
            }
            return Win.GetForegroundWindow() == h;
        }

        // --- ekrani okuma ---------------------------------------------------------

        static readonly Dictionary<int, string> Clickable = Kinds();
        static Dictionary<int, string> Kinds()
        {
            Dictionary<int, string> d = new Dictionary<int, string>();
            d[ControlType.Button.Id] = "Button"; d[ControlType.Hyperlink.Id] = "Link"; d[ControlType.MenuItem.Id] = "MenuItem";
            d[ControlType.TabItem.Id] = "Tab"; d[ControlType.ListItem.Id] = "ListItem"; d[ControlType.CheckBox.Id] = "CheckBox";
            d[ControlType.RadioButton.Id] = "Radio"; d[ControlType.TreeItem.Id] = "TreeItem"; d[ControlType.SplitButton.Id] = "Button";
            d[ControlType.Edit.Id] = "Edit"; d[ControlType.ComboBox.Id] = "ComboBox"; d[ControlType.Document.Id] = "Document";
            return d;
        }

        /// <summary>
        /// Pencereyi tek bir onbellekli UI Automation cagrisiyla okur: tiklanabilir
        /// ogeler, bolum basliklari ve ekranda yazan kisa metinler.
        /// </summary>
        static Dictionary<string, object> Look(IntPtr h, bool unnamed)
        {
            if (h == IntPtr.Zero) h = Front();
            if (h == IntPtr.Zero || !Win.IsWindow(h)) return Bad("pencere yok");
            CacheRequest req = new CacheRequest();
            foreach (AutomationProperty p in new[] { AutomationElement.NameProperty, AutomationElement.ControlTypeProperty,
                AutomationElement.BoundingRectangleProperty, AutomationElement.IsPasswordProperty,
                AutomationElement.LocalizedControlTypeProperty, ValuePattern.ValueProperty }) req.Add(p);
            req.TreeScope = TreeScope.Subtree;
            req.TreeFilter = new PropertyCondition(AutomationElement.IsOffscreenProperty, false);
            req.AutomationElementMode = AutomationElementMode.None;

            List<El> web = new List<El>(), els = new List<El>();
            List<string> texts = new List<string>();
            bool password = false, browser = Class(h).StartsWith("Chrome_WidgetWin");
            AutomationElement root = AutomationElement.FromHandle(h).GetUpdatedCache(req);
            System.Windows.Rect box = root.Cached.BoundingRectangle;
            Stack<KeyValuePair<AutomationElement, bool>> stack = new Stack<KeyValuePair<AutomationElement, bool>>();
            stack.Push(new KeyValuePair<AutomationElement, bool>(root, false));
            int seen = 0;
            while (stack.Count > 0 && web.Count + els.Count < 400 && seen++ < 8000)
            {
                KeyValuePair<AutomationElement, bool> top = stack.Pop();
                AutomationElement.AutomationElementInformation c = top.Key.Cached;
                string kind; int type = c.ControlType == null ? 0 : c.ControlType.Id;
                Clickable.TryGetValue(type, out kind);
                System.Windows.Rect b = c.BoundingRectangle;
                double cx = b.IsEmpty ? 0 : b.X + b.Width / 2, cy = b.IsEmpty ? 0 : b.Y + b.Height / 2;
                bool on = !b.IsEmpty && b.Width > 0 && b.Height > 0 && box.Contains(cx, cy);
                bool inPage = top.Value || (kind == "Document" && on);
                string name = (c.Name ?? "").Trim(), local = c.LocalizedControlType ?? "";
                bool isText = type == ControlType.Text.Id;
                bool heading = isText && (local == "heading" || local == "başlık" || local == "заголовок");
                List<El> into = inPage ? web : els;
                if (kind == "Edit" && c.IsPassword) password = true;
                // Tarayicida sayfanin kendisi hedef degildir: ortasina tiklamak rastgele bir yere basar.
                if (on && (name.Length > 0 || unnamed || kind == "Edit") && (kind != null || heading) && !(browser && kind == "Document"))
                {
                    El e = new El { n = name, t = heading ? "Heading" : kind, x = (int)cx, y = (int)cy, w = (int)b.Width, h = (int)b.Height, p = c.IsPassword, v = "" };
                    if (kind == "Edit" || kind == "ComboBox")
                    {
                        string v = c.IsPassword ? null : top.Key.GetCachedPropertyValue(ValuePattern.ValueProperty, false) as string;
                        if (!string.IsNullOrEmpty(v)) e.v = v.Length > 80 ? v.Substring(0, 80) + "…" : v;
                    }
                    El prev = into.Count > 0 ? into[into.Count - 1] : null;
                    if (name.Length == 0 || prev == null || prev.n != name) into.Add(e);
                    else if (!heading) into[into.Count - 1] = e; // liste ogesi, sonra kendi baglantisi: baglanti kalsin
                }
                else if (isText && on && name.Length > 0 && name.Length <= 200 && texts.Count < 60 && HasWord(name) && !texts.Contains(name)) texts.Add(name);
                AutomationElementCollection kids = top.Key.CachedChildren;
                for (int i = kids.Count - 1; i >= 0; i--) stack.Push(new KeyValuePair<AutomationElement, bool>(kids[i], inPage));
            }
            web.AddRange(els);
            Dictionary<string, object> d = Info(h);
            d["els"] = web; d["texts"] = texts; d["password"] = password; d["browser"] = browser;
            d["box"] = new[] { (int)box.X, (int)box.Y, (int)box.Width, (int)box.Height };
            return d;
        }

        static bool HasWord(string s) { foreach (char c in s) if (char.IsLetterOrDigit(c)) return true; return false; }

        static Dictionary<string, object> Focused()
        {
            Dictionary<string, object> d = Ok();
            AutomationElement f = AutomationElement.FocusedElement;
            if (f == null) { d["type"] = ""; d["name"] = ""; d["password"] = false; return d; }
            string kind; Clickable.TryGetValue(f.Current.ControlType.Id, out kind);
            d["type"] = kind ?? ""; d["name"] = f.Current.Name ?? ""; d["password"] = f.Current.IsPassword;
            return d;
        }

        static bool PasswordFocused() { try { AutomationElement f = AutomationElement.FocusedElement; return f != null && f.Current.IsPassword; } catch { return false; } }

        /// <summary>Pencerenin resmi, tiklanabilir her ogenin kosesinde numarasiyla.</summary>
        static Dictionary<string, object> Shot(IntPtr h, Dictionary<string, object> r)
        {
            if (!Win.IsWindow(h)) return Bad("pencere yok");
            Focus(h); Hide(); Thread.Sleep(250);
            System.Windows.Rect w = AutomationElement.FromHandle(h).Current.BoundingRectangle;
            Rectangle box = Rectangle.Intersect(new Rectangle((int)w.X, (int)w.Y, (int)w.Width, (int)w.Height), SystemInformation.VirtualScreen);
            if (box.Width < 10 || box.Height < 10) return Bad("pencere görünmüyor");
            using (Bitmap img = new Bitmap(box.Width, box.Height))
            using (Graphics g = Graphics.FromImage(img))
            using (Font f = new Font("Arial", 14, FontStyle.Bold, GraphicsUnit.Pixel))
            {
                g.CopyFromScreen(box.Location, Point.Empty, box.Size);
                object ms; int n = 0;
                if (r.TryGetValue("marks", out ms) && ms is System.Collections.IEnumerable)
                    foreach (object o in (System.Collections.IEnumerable)ms)
                    {
                        n++;
                        Dictionary<string, object> m = (Dictionary<string, object>)o;
                        int x = Int(m, "x") - Int(m, "w") / 2 - box.X, y = Int(m, "y") - Int(m, "h") / 2 - box.Y;
                        SizeF s = g.MeasureString(n.ToString(), f);
                        g.FillRectangle(Brushes.Firebrick, x, y, s.Width, 16);
                        g.DrawString(n.ToString(), f, Brushes.White, x, y);
                    }
                double k = Math.Min(1.0, 1568.0 / Math.Max(box.Width, box.Height));
                using (Bitmap small = new Bitmap((int)(box.Width * k), (int)(box.Height * k)))
                using (Graphics q = Graphics.FromImage(small))
                using (MemoryStream mem = new MemoryStream())
                {
                    q.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    q.DrawImage(img, 0, 0, small.Width, small.Height);
                    EncoderParameters ep = new EncoderParameters(1);
                    ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 85L);
                    foreach (ImageCodecInfo ci in ImageCodecInfo.GetImageEncoders()) if (ci.MimeType == "image/jpeg") small.Save(mem, ci, ep);
                    Dictionary<string, object> d = Ok();
                    d["jpeg"] = Convert.ToBase64String(mem.ToArray());
                    return d;
                }
            }
        }

        // --- gercek girdi ---------------------------------------------------------

        static void Show(int x, int y) { string s = note; try { overlay.BeginInvoke((Action)delegate { overlay.Put(x, y, s); }); } catch { } }
        static void Hide() { try { overlay.Invoke((Action)delegate { overlay.Hide(); }); } catch { } }

        static void Send(Win.INPUT i) { Win.SendInput(1, new[] { i }, Marshal.SizeOf(typeof(Win.INPUT))); }
        static void Mouse(uint flags, int data) { Win.INPUT i = new Win.INPUT(); i.u.mi.flags = flags; i.u.mi.data = unchecked((uint)data); Send(i); }
        static void Key(int vk, bool up)
        {
            Win.INPUT i = new Win.INPUT(); i.type = 1; i.u.ki.vk = (ushort)vk;
            bool ext = (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B;
            i.u.ki.flags = (up ? 2u : 0u) | (ext ? 1u : 0u);
            Send(i);
        }

        /// <summary>Fareyi hafif bir yayla goturur ki kullanici nereye gittigini gorsun.</summary>
        static bool Glide(int x, int y)
        {
            Win.POINT s; Win.GetCursorPos(out s);
            double dist = Math.Sqrt(Math.Pow(x - s.X, 2) + Math.Pow(y - s.Y, 2));
            int steps = 24, ms = (int)(200 + Math.Min(200, dist / 5));
            double bend = Math.Min(60, dist / 8);
            for (int i = 1; i <= steps; i++)
            {
                double t = (double)i / steps, k = t * t * (3 - 2 * t);
                int px = (int)(s.X + (x - s.X) * k), py = (int)(s.Y + (y - s.Y) * k - Math.Sin(Math.PI * k) * bend);
                if (i == steps) { px = x; py = y; }
                Win.SetCursorPos(px, py); Show(px, py);
                Win.POINT put; Win.GetCursorPos(out put); // ekran kenari noktayi degistirebilir
                Thread.Sleep(Math.Max(1, ms / steps));
                mark = put;
                if (why.Length > 0 || UserMoved()) return false;
            }
            return true;
        }

        /// <summary>Nokta gercekten bu pencerenin mi, yoksa ustunde baska bir pencere mi var?</summary>
        static bool Owns(IntPtr h, int x, int y)
        {
            Win.POINT p; p.X = x; p.Y = y;
            IntPtr at = Win.WindowFromPoint(p);
            return Win.GetAncestor(at, 2) == Win.GetAncestor(h, 2) || Win.GetAncestor(at, 3) == Win.GetAncestor(h, 3) || Pid(at) == Pid(h);
        }

        static Dictionary<string, object> Click(IntPtr h, int x, int y, bool dbl, bool right)
        {
            if (!Win.IsWindow(h)) return Bad("O pencere kapanmış.");
            if (!Focus(h)) return Bad("Windows o pencereyi öne getirmeme izin vermedi.");
            if (!Glide(x, y)) return Bad(why);
            if (!Owns(h, x, y)) return Bad("O noktanın üstünde başka bir pencere var; tıklamadım.");
            for (int i = 0; i < (dbl ? 2 : 1); i++)
            {
                Mouse(right ? 0x0008u : 0x0002u, 0); Thread.Sleep(20);
                Mouse(right ? 0x0010u : 0x0004u, 0); Thread.Sleep(50);
            }
            return Ok();
        }

        static Dictionary<string, object> Scroll(IntPtr h, int x, int y, int clicks)
        {
            if (!Win.IsWindow(h)) return Bad("O pencere kapanmış.");
            if (!Focus(h)) return Bad("Windows o pencereyi öne getirmeme izin vermedi.");
            if (!Glide(x, y)) return Bad(why);
            if (!Owns(h, x, y)) return Bad("O noktanın üstünde başka bir pencere var; kaydırmadım.");
            for (int i = 0; i < Math.Min(30, Math.Abs(clicks)) && why.Length == 0; i++) { Mouse(0x0800, clicks > 0 ? 120 : -120); Thread.Sleep(30); }
            return Ok();
        }

        static readonly Dictionary<string, int> Vk = new Dictionary<string, int> {
            {"ctrl",0x11},{"shift",0x10},{"alt",0x12},{"win",0x5B},{"enter",0x0D},{"esc",0x1B},{"tab",0x09},{"space",0x20},
            {"backspace",0x08},{"delete",0x2E},{"up",0x26},{"down",0x28},{"left",0x25},{"right",0x27},{"pageup",0x21},{"pagedown",0x22},
            {"home",0x24},{"end",0x23},{"insert",0x2D},{"plus",0xBB},{"minus",0xBD},{"comma",0xBC},{"period",0xBE} };

        static Dictionary<string, object> Keys(IntPtr h, string combo)
        {
            List<int> vks = new List<int>(); bool chars = true; int f;
            foreach (string k in combo.Split('+'))
            {
                int vk;
                if (Vk.TryGetValue(k, out vk)) { vks.Add(vk); if (vk != 0x10) chars = false; }
                else if (k.Length == 1 && ((k[0] >= 'a' && k[0] <= 'z') || (k[0] >= '0' && k[0] <= '9'))) vks.Add(char.ToUpperInvariant(k[0]));
                else if (k.Length > 1 && k[0] == 'f' && int.TryParse(k.Substring(1), out f) && f >= 1 && f <= 12) { vks.Add(0x6F + f); chars = false; }
                else return Bad("Bilinmeyen tuş: " + k);
            }
            if (!Win.IsWindow(h)) return Bad("O pencere kapanmış.");
            if (!Focus(h)) return Bad("Windows o pencereyi öne getirmeme izin vermedi.");
            if (chars && PasswordFocused()) return Bad("Odakta parola alanı var; oraya yazmam.");
            if (why.Length > 0) return Bad(why);
            if (vks.Contains(0x1B)) Interlocked.Exchange(ref quietUntil, Now() + 500);
            foreach (int v in vks) Key(v, false);
            Thread.Sleep(20);
            for (int i = vks.Count - 1; i >= 0; i--) Key(vks[i], true);
            return Ok();
        }

        static Dictionary<string, object> TypeText(IntPtr h, string text, string newline)
        {
            if (!Win.IsWindow(h)) return Bad("O pencere kapanmış.");
            if (!Focus(h)) return Bad("Windows o pencereyi öne getirmeme izin vermedi.");
            if (PasswordFocused()) return Bad("Odakta parola alanı var; oraya yazmam.");
            uint pid = Pid(h);
            for (int n = 0; n < text.Length; n++)
            {
                if (why.Length > 0) return Bad(why);
                // Yazarken baska bir pencere one cikarsa kalan metin oraya gitmesin.
                IntPtr fg = Win.GetForegroundWindow();
                if (fg != h && Pid(fg) != pid) return Bad("Yazarken başka bir pencere öne geçti; " + n + " harften sonra durdum.");
                if (text[n] == '\n')
                {
                    if (newline == "shift+enter") Key(0x10, false);
                    Key(0x0D, false); Key(0x0D, true);
                    if (newline == "shift+enter") Key(0x10, true);
                    Thread.Sleep(20);
                    continue;
                }
                for (int up = 0; up < 2; up++)
                {
                    Win.INPUT i = new Win.INPUT(); i.type = 1; i.u.ki.scan = text[n]; i.u.ki.flags = up == 0 ? 4u : 6u;
                    Send(i);
                }
                Thread.Sleep(20); // Windows 11 Not Defteri daha hizlisinda harf atliyor
            }
            return Ok();
        }
    }
}
