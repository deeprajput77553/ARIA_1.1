using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;
using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;

namespace AriaWinSdk;

internal static class Program
{
    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    private static extern bool LockWorkStation();

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool GetTokenInformation(IntPtr TokenHandle, int TokenInformationClass, out TOKEN_ELEVATION TokenInformation, int TokenInformationLength, out int ReturnLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    [StructLayout(LayoutKind.Sequential)]
    private struct TOKEN_ELEVATION { public int TokenIsElevated; }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT
    {
        public uint type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT
    {
        public int dx, dy;
        public uint mouseData, dwFlags, time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT
    {
        public ushort wVk, wScan;
        public uint dwFlags, time;
        public IntPtr dwExtraInfo;
    }

    private const uint INPUT_MOUSE = 0;
    private const uint INPUT_KEYBOARD = 1;
    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    private const uint MOUSEEVENTF_WHEEL = 0x0800;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const uint KEYEVENTF_UNICODE = 0x0004;

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetCurrentPackageFullName(ref int packageFullNameLength, StringBuilder? packageFullName);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left, Top, Right, Bottom;
    }

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    [STAThread]
    private static void Main(string[] args)
    {
        if (args.Length >= 2 && args[0] == "--elevated-actions")
        {
            try
            {
                var json = Encoding.UTF8.GetString(Convert.FromBase64String(args[1]));
                using var doc = JsonDocument.Parse(json);
                ExecuteInputActions(doc.RootElement, allowElevateSpawn: false);
            }
            catch { }
            return;
        }

        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = Encoding.UTF8;

        string? line;
        while ((line = Console.ReadLine()) != null)
        {
            line = line.TrimStart('\uFEFF');
            if (string.IsNullOrWhiteSpace(line)) continue;

            string id = "";
            try
            {
                using var doc = JsonDocument.Parse(line);
                var root = doc.RootElement;
                id = root.TryGetProperty("id", out var idProp) ? idProp.GetString() ?? "" : "";
                var cmd = root.TryGetProperty("cmd", out var cmdProp) ? cmdProp.GetString() ?? "" : "";

                object result = cmd switch
                {
                    "ping" => new { ok = true, runtime = "net8.0-windows" },
                    "get_active_window" => GetActiveWindowInfo(),
                    "lock_screen" => new { locked = LockWorkStation() },
                    "get_ui_tree" => GetForegroundUiTree(),
                    "list_tabs" => ListBrowserTabs(root),
                    "switch_tab" => SwitchBrowserTab(root),
                    "input_action" => ExecuteInputActions(root, allowElevateSpawn: true),
                    "show_notification" => ShowBalloonNotification(root),
                    "get_notifications" => GetWindowsNotifications(root),
                    _ => throw new InvalidOperationException($"Unknown command: {cmd}")
                };

                WriteResponse(new { id, ok = true, result });
            }
            catch (Exception ex)
            {
                WriteResponse(new { id, ok = false, error = ex.Message });
            }
        }
    }

    private static void WriteResponse(object payload)
    {
        Console.WriteLine(JsonSerializer.Serialize(payload, JsonOpts));
        Console.Out.Flush();
    }

    private static object GetActiveWindowInfo()
    {
        var hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return new { hwnd = "0", title = "", processName = "", pid = 0 };

        var sb = new StringBuilder(512);
        GetWindowText(hwnd, sb, sb.Capacity);
        GetWindowThreadProcessId(hwnd, out uint pid);

        string procName = "";
        try { procName = Process.GetProcessById((int)pid).ProcessName; } catch { }

        GetWindowRect(hwnd, out var rect);
        return new
        {
            hwnd = hwnd.ToInt64().ToString(),
            pid = (int)pid,
            processName = procName,
            title = sb.ToString(),
            bounds = new
            {
                x = rect.Left,
                y = rect.Top,
                width = Math.Max(0, rect.Right - rect.Left),
                height = Math.Max(0, rect.Bottom - rect.Top)
            }
        };
    }

    private static object? ReadElementInfo(AutomationElement el, string scope)
    {
        try
        {
            var cur = el.Current;
            if (cur.IsOffscreen) return null;
            var r = cur.BoundingRectangle;
            if (r.IsEmpty || r.Width <= 2 || r.Height <= 2 || double.IsInfinity(r.Width) || double.IsInfinity(r.Left) || double.IsNaN(r.Left))
                return null;

            string typeName = cur.ControlType.ProgrammaticName.Replace("ControlType.", "");
            string name = (cur.Name ?? "").Trim();
            if (name.Length > 220) name = name.Substring(0, 220);

            string val = "";
            if (typeName == "Edit" || typeName == "ComboBox")
            {
                if (el.TryGetCurrentPattern(ValuePattern.Pattern, out object vpObj) && vpObj is ValuePattern vp)
                {
                    val = (vp.Current.Value ?? "").Trim();
                    if (val.Length > 220) val = val.Substring(0, 220);
                }
            }

            bool isSelected = false;
            if (el.TryGetCurrentPattern(SelectionItemPattern.Pattern, out object spObj) && spObj is SelectionItemPattern sp)
            {
                isSelected = sp.Current.IsSelected;
            }

            bool isChecked = false;
            if (el.TryGetCurrentPattern(TogglePattern.Pattern, out object tpObj) && tpObj is TogglePattern tp)
            {
                isChecked = tp.Current.ToggleState == ToggleState.On;
            }

            if (string.IsNullOrEmpty(name) && string.IsNullOrEmpty(val) && typeName != "Edit" && typeName != "ComboBox")
                return null;

            int x = (int)Math.Round(r.Left);
            int y = (int)Math.Round(r.Top);
            int w = (int)Math.Round(r.Width);
            int h = (int)Math.Round(r.Height);
            int cx = (int)Math.Round(x + w / 2.0);
            int cy = (int)Math.Round(y + h / 2.0);

            return new
            {
                name,
                value = val,
                scope,
                controlType = typeName,
                automationId = (cur.AutomationId ?? "").Trim(),
                x,
                y,
                width = w,
                height = h,
                centerX = cx,
                centerY = cy,
                bounds = new { x, y, width = w, height = h },
                isEnabled = cur.IsEnabled,
                isSelected,
                isChecked
            };
        }
        catch
        {
            return null;
        }
    }

    private static object GetForegroundUiTree()
    {
        var hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero)
        {
            return new
            {
                ok = false,
                windowTitle = "",
                windowHandle = "0",
                hwnd = "0",
                processId = 0,
                hasDocument = false,
                pageUrl = "",
                count = 0,
                elementCount = 0,
                elements = Array.Empty<object>()
            };
        }

        var root = AutomationElement.FromHandle(hwnd);
        if (root == null)
        {
            return new
            {
                ok = false,
                windowTitle = "",
                windowHandle = hwnd.ToInt64().ToString(),
                hwnd = hwnd.ToInt64().ToString(),
                processId = 0,
                hasDocument = false,
                pageUrl = "",
                count = 0,
                elementCount = 0,
                elements = Array.Empty<object>()
            };
        }

        var sb = new StringBuilder(512);
        GetWindowText(hwnd, sb, sb.Capacity);
        string winTitle = sb.ToString().Trim();
        if (string.IsNullOrEmpty(winTitle))
        {
            try { winTitle = (root.Current.Name ?? "").Trim(); } catch { }
        }
        GetWindowThreadProcessId(hwnd, out uint pid);

        var elements = new List<object>();
        string pageUrl = "";
        AutomationElement? docEl = null;

        try
        {
            var docCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document);
            var docs = root.FindAll(TreeScope.Descendants, docCond);
            for (int i = 0; i < docs.Count; i++)
            {
                try
                {
                    var d = docs[i];
                    var dr = d.Current.BoundingRectangle;
                    if (!d.Current.IsOffscreen && dr.Width > 200 && dr.Height > 150)
                    {
                        docEl = d;
                        break;
                    }
                }
                catch { }
            }
        }
        catch { }

        if (docEl != null)
        {
            var docBounds = docEl.Current.BoundingRectangle;
            int chromeCount = 0;
            try
            {
                var editCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit);
                var edits = root.FindAll(TreeScope.Descendants, editCond);
                for (int i = 0; i < edits.Count && chromeCount < 6; i++)
                {
                    try
                    {
                        var el = edits[i];
                        var er = el.Current.BoundingRectangle;
                        if (er.Top >= docBounds.Top) continue;
                        var info = ReadElementInfo(el, "chrome");
                        if (info != null)
                        {
                            elements.Add(info);
                            chromeCount++;
                            if (string.IsNullOrEmpty(pageUrl))
                            {
                                var elName = (el.Current.Name ?? "").ToLowerInvariant();
                                if (el.TryGetCurrentPattern(ValuePattern.Pattern, out object vpObj) && vpObj is ValuePattern vp)
                                {
                                    var v = (vp.Current.Value ?? "").Trim();
                                    if (!string.IsNullOrEmpty(v) && (elName.Contains("address") || elName.Contains("search") || elName.Contains("url") || v.StartsWith("http") || v.Contains(".")))
                                    {
                                        pageUrl = v;
                                    }
                                }
                            }
                        }
                    }
                    catch { }
                }

                var btnCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button);
                var btns = root.FindAll(TreeScope.Descendants, btnCond);
                for (int i = 0; i < btns.Count && chromeCount < 15; i++)
                {
                    try
                    {
                        var el = btns[i];
                        var er = el.Current.BoundingRectangle;
                        if (er.Top >= docBounds.Top) continue;
                        var bn = (el.Current.Name ?? "").ToLowerInvariant();
                        if (!bn.Contains("back") && !bn.Contains("forward") && !bn.Contains("reload") && !bn.Contains("refresh") && !bn.Contains("new tab") && !bn.Contains("incognito") && !bn.Contains("address") && !bn.Contains("search"))
                            continue;
                        var info = ReadElementInfo(el, "chrome");
                        if (info != null)
                        {
                            elements.Add(info);
                            chromeCount++;
                        }
                    }
                    catch { }
                }
            }
            catch { }

            Condition[] groups = new Condition[]
            {
                new OrCondition(
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ComboBox),
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.CheckBox),
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.RadioButton)
                ),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Hyperlink),
                new OrCondition(
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.MenuItem),
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ListItem)
                )
            };

            int pageCount = 0;
            const int pageLimit = 100;
            foreach (var gCond in groups)
            {
                if (pageCount >= pageLimit) break;
                try
                {
                    var found = docEl.FindAll(TreeScope.Descendants, gCond);
                    for (int i = 0; i < found.Count && pageCount < pageLimit; i++)
                    {
                        var info = ReadElementInfo(found[i], "page");
                        if (info != null)
                        {
                            elements.Add(info);
                            pageCount++;
                        }
                    }
                }
                catch { }
            }
        }
        else
        {
            var cond = new OrCondition(
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ComboBox),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.MenuItem),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Hyperlink),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.CheckBox),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.RadioButton),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ListItem)
            );
            var found = root.FindAll(TreeScope.Descendants, cond);
            for (int i = 0; i < found.Count && elements.Count < 80; i++)
            {
                var info = ReadElementInfo(found[i], "window");
                if (info != null) elements.Add(info);
            }
        }

        string hwndStr = hwnd.ToInt64().ToString();
        return new
        {
            ok = true,
            windowTitle = winTitle,
            windowHandle = hwndStr,
            hwnd = hwndStr,
            processId = (int)pid,
            hasDocument = docEl != null,
            pageUrl,
            count = elements.Count,
            elementCount = elements.Count,
            elements
        };
    }

    private static object ShowBalloonNotification(JsonElement root)
    {
        var title = root.TryGetProperty("title", out var tProp) ? (tProp.GetString() ?? "Aria") : "Aria";
        var message = root.TryGetProperty("message", out var mProp) ? (mProp.GetString() ?? "") : "";
        if (string.IsNullOrWhiteSpace(message))
        {
            throw new InvalidOperationException("Notification message is empty");
        }

        var done = new ManualResetEventSlim(false);
        Exception? err = null;
        var thread = new Thread(() =>
        {
            try
            {
                using var notifyIcon = new NotifyIcon
                {
                    Icon = SystemIcons.Information,
                    Visible = true,
                    BalloonTipTitle = title,
                    BalloonTipText = message,
                    BalloonTipIcon = ToolTipIcon.Info
                };
                notifyIcon.ShowBalloonTip(5000);
                done.Set();
                Thread.Sleep(5500);
                notifyIcon.Visible = false;
            }
            catch (Exception ex)
            {
                err = ex;
                done.Set();
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.IsBackground = true;
        thread.Start();
        done.Wait(2000);
        if (err != null) throw err;
        return new { shown = true, via = "AriaWinSdk" };
    }

    private static bool HasPackageIdentity()
    {
        try
        {
            int len = 0;
            int rc = GetCurrentPackageFullName(ref len, null);
            return rc != 15700; // APPMODEL_ERROR_NO_PACKAGE
        }
        catch
        {
            return false;
        }
    }

    private static object GetWindowsNotifications(JsonElement root)
    {
        if (!HasPackageIdentity())
        {
            return new
            {
                available = false,
                needsPackageIdentity = true,
                status = "no_package_identity",
                reason = "Windows restricts UserNotificationListener to apps with MSIX Package Identity (register Aria with Sparse MSIX identity to read notifications inside the same Aria app).",
                notifications = Array.Empty<object>()
            };
        }

        int limit = root.TryGetProperty("limit", out var limProp) && limProp.TryGetInt32(out int l) ? Math.Clamp(l, 1, 50) : 15;
        var listener = UserNotificationListener.Current;
        var access = listener.GetAccessStatus();
        if (access == UserNotificationListenerAccessStatus.Unspecified)
        {
            access = listener.RequestAccessAsync().AsTask().GetAwaiter().GetResult();
        }
        if (access != UserNotificationListenerAccessStatus.Allowed)
        {
            return new
            {
                available = false,
                needsPackageIdentity = false,
                status = access.ToString().ToLowerInvariant(),
                reason = $"Windows notification access status is {access}. Enable it in Windows Settings -> Privacy & security -> Notifications.",
                notifications = Array.Empty<object>()
            };
        }

        var rawList = listener.GetNotificationsAsync(NotificationKinds.Toast).AsTask().GetAwaiter().GetResult();
        var items = new List<object>();
        foreach (var n in rawList.OrderByDescending(x => x.CreationTime).Take(limit))
        {
            string appName = n.AppInfo?.DisplayInfo?.DisplayName ?? "Windows App";
            if (appName.Equals("Aria", StringComparison.OrdinalIgnoreCase)) continue;
            string title = "";
            string body = "";
            try
            {
                var binding = n.Notification?.Visual?.GetBinding(KnownNotificationBindings.ToastGeneric);
                var texts = binding?.GetTextElements()?.ToList();
                if (texts != null && texts.Count > 0)
                {
                    title = texts[0].Text ?? "";
                    if (texts.Count > 1)
                    {
                        body = string.Join(" ", texts.Skip(1).Select(t => t.Text).Where(s => !string.IsNullOrWhiteSpace(s)));
                    }
                }
            }
            catch { }

            items.Add(new
            {
                id = n.Id.ToString(),
                appName,
                sourceName = appName,
                title,
                body,
                receivedAt = n.CreationTime.UtcDateTime.ToString("O")
            });
        }

        return new
        {
            available = true,
            needsPackageIdentity = false,
            status = "allowed",
            count = items.Count,
            notifications = items
        };
    }

    private static bool IsSelfElevated()
    {
        using var identity = WindowsIdentity.GetCurrent();
        return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
    }

    private static bool IsForegroundWindowElevated()
    {
        var hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return false;
        GetWindowThreadProcessId(hwnd, out uint pid);
        if (pid == 0) return false;
        IntPtr hProc = OpenProcess(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION */, false, pid);
        if (hProc == IntPtr.Zero)
        {
            return Marshal.GetLastWin32Error() == 5; // ERROR_ACCESS_DENIED often indicates higher integrity
        }
        try
        {
            if (!OpenProcessToken(hProc, 0x0008 /* TOKEN_QUERY */, out IntPtr hTok)) return false;
            try
            {
                if (GetTokenInformation(hTok, 20 /* TokenElevation */, out TOKEN_ELEVATION elev, Marshal.SizeOf<TOKEN_ELEVATION>(), out _))
                {
                    return elev.TokenIsElevated != 0;
                }
            }
            finally { CloseHandle(hTok); }
        }
        finally { CloseHandle(hProc); }
        return false;
    }

    private static string NormalizeBrowserName(string procName)
    {
        var p = procName.ToLowerInvariant();
        if (p == "chrome") return "chrome";
        if (p == "brave") return "brave";
        if (p == "msedge") return "edge";
        if (p == "firefox") return "firefox";
        return p;
    }

    private static string TryReadBrowserAddressUrl(AutomationElement winRoot)
    {
        try
        {
            var editCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit);
            var edits = winRoot.FindAll(TreeScope.Descendants, editCond);
            for (int i = 0; i < Math.Min(edits.Count, 12); i++)
            {
                var el = edits[i];
                string name = (el.Current.Name ?? "").ToLowerInvariant();
                if (!name.Contains("address") && !name.Contains("search") && !name.Contains("url")) continue;
                if (el.TryGetCurrentPattern(ValuePattern.Pattern, out object patObj) && patObj is ValuePattern vp)
                {
                    return vp.Current.Value ?? "";
                }
            }
        }
        catch { }
        return "";
    }

    private static List<(AutomationElement tabEl, string browser, string title, string url, bool active, bool isPrivate, string hwnd, string windowTitle)> CollectBrowserTabs(string browserFilter)
    {
        var targetProcs = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "chrome", "brave", "msedge", "firefox" };
        var filter = (browserFilter ?? "").Trim().ToLowerInvariant();
        if (filter == "edge") filter = "msedge";

        var results = new List<(AutomationElement, string, string, string, bool, bool, string, string)>();
        var root = AutomationElement.RootElement;
        var winCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Window);
        var windows = root.FindAll(TreeScope.Children, winCond);

        for (int w = 0; w < windows.Count; w++)
        {
            try
            {
                var win = windows[w];
                int pid = win.Current.ProcessId;
                string procName = "";
                try { procName = Process.GetProcessById(pid).ProcessName; } catch { continue; }
                if (!targetProcs.Contains(procName)) continue;
                if (!string.IsNullOrEmpty(filter) && !procName.Equals(filter, StringComparison.OrdinalIgnoreCase)) continue;

                string winTitle = win.Current.Name ?? "";
                string hwnd = win.Current.NativeWindowHandle.ToString();
                bool isPrivate = winTitle.Contains("Private", StringComparison.OrdinalIgnoreCase)
                    || winTitle.Contains("Incognito", StringComparison.OrdinalIgnoreCase)
                    || winTitle.Contains("InPrivate", StringComparison.OrdinalIgnoreCase);
                string browser = NormalizeBrowserName(procName);
                string activeUrl = TryReadBrowserAddressUrl(win);

                var tabCond = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem);
                var tabs = win.FindAll(TreeScope.Descendants, tabCond);
                for (int t = 0; t < Math.Min(tabs.Count, 80); t++)
                {
                    try
                    {
                        var tab = tabs[t];
                        string title = (tab.Current.Name ?? "").Trim();
                        if (string.IsNullOrEmpty(title)) continue;
                        bool isSelected = false;
                        if (tab.TryGetCurrentPattern(SelectionItemPattern.Pattern, out object selObj) && selObj is SelectionItemPattern sp)
                        {
                            isSelected = sp.Current.IsSelected;
                        }
                        results.Add((tab, browser, title, isSelected ? activeUrl : "", isSelected, isPrivate, hwnd, winTitle));
                    }
                    catch { }
                }
            }
            catch { }
        }
        return results;
    }

    private static object ListBrowserTabs(JsonElement root)
    {
        string browser = root.TryGetProperty("browser", out var bProp) ? (bProp.GetString() ?? "") : "";
        var items = CollectBrowserTabs(browser)
            .Select(t => new
            {
                browser = t.browser,
                name = t.title,
                title = t.title,
                url = t.url,
                isSelected = t.active,
                active = t.active,
                isPrivate = t.isPrivate,
                hwnd = t.hwnd,
                windowTitle = t.windowTitle
            })
            .ToList();
        return new { ok = true, tabs = items, tabCount = items.Count };
    }

    private static object SwitchBrowserTab(JsonElement root)
    {
        string query = (root.TryGetProperty("query", out var qProp) ? qProp.GetString() : "") ?? "";
        string browser = (root.TryGetProperty("browser", out var bProp) ? bProp.GetString() : "") ?? "";
        bool background = root.TryGetProperty("background", out var bgProp) && bgProp.GetBoolean();

        if (string.IsNullOrWhiteSpace(query))
        {
            return new { ok = false, error = "Empty tab query" };
        }

        var tabs = CollectBrowserTabs(browser);
        string qLower = query.Trim().ToLowerInvariant();
        var match = tabs.FirstOrDefault(t =>
            t.title.ToLowerInvariant().Contains(qLower) ||
            (!string.IsNullOrEmpty(t.url) && t.url.ToLowerInvariant().Contains(qLower))
        );

        if (match.tabEl == null)
        {
            return new { ok = false, error = $"No open tab matching '{query}'" };
        }

        if (match.tabEl.TryGetCurrentPattern(SelectionItemPattern.Pattern, out object selObj) && selObj is SelectionItemPattern sp)
        {
            sp.Select();
        }
        if (!background)
        {
            try
            {
                IntPtr hwnd = long.TryParse(match.hwnd, out long hVal) ? new IntPtr(hVal) : IntPtr.Zero;
                if (hwnd == IntPtr.Zero)
                {
                    var walker = TreeWalker.ControlViewWalker;
                    AutomationElement? cur = match.tabEl;
                    for (int i = 0; i < 12 && cur != null; i++)
                    {
                        if (cur.Current.ControlType == ControlType.Window && cur.Current.NativeWindowHandle != 0)
                        {
                            hwnd = new IntPtr(cur.Current.NativeWindowHandle);
                            break;
                        }
                        cur = walker.GetParent(cur);
                    }
                }
                if (hwnd != IntPtr.Zero)
                {
                    if (IsIconic(hwnd)) ShowWindow(hwnd, 9 /* SW_RESTORE */);
                    var fg = GetForegroundWindow();
                    uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out _) : 0;
                    uint targetTid = GetWindowThreadProcessId(hwnd, out _);
                    uint selfTid = GetCurrentThreadId();
                    bool attachedFg = fgTid != 0 && fgTid != selfTid && AttachThreadInput(selfTid, fgTid, true);
                    bool attachedTarget = targetTid != 0 && targetTid != selfTid && AttachThreadInput(selfTid, targetTid, true);
                    try
                    {
                        BringWindowToTop(hwnd);
                        SetForegroundWindow(hwnd);
                    }
                    finally
                    {
                        if (attachedFg) AttachThreadInput(selfTid, fgTid, false);
                        if (attachedTarget) AttachThreadInput(selfTid, targetTid, false);
                    }
                }
            }
            catch { }
        }

        return new
        {
            ok = true,
            tab = match.title,
            matched = match.title,
            browser = match.browser,
            windowTitle = match.windowTitle,
            method = "SelectionItemPattern",
            background
        };
    }

    private static ushort MapVirtualKey(string key)
    {
        return key.Trim().ToLowerInvariant() switch
        {
            "ctrl" or "control" => 0x11,
            "alt" or "menu" => 0x12,
            "shift" => 0x10,
            "win" or "lwin" or "meta" => 0x5B,
            "enter" or "return" => 0x0D,
            "tab" => 0x09,
            "esc" or "escape" => 0x1B,
            "space" => 0x20,
            "backspace" => 0x08,
            "delete" or "del" => 0x2E,
            "up" => 0x26,
            "down" => 0x28,
            "left" => 0x25,
            "right" => 0x27,
            "home" => 0x24,
            "end" => 0x23,
            "pageup" => 0x21,
            "pagedown" => 0x22,
            _ when key.Length == 1 => (ushort)char.ToUpperInvariant(key[0]),
            _ => 0
        };
    }

    private static void SendMouseFlags(uint flags, uint mouseData = 0)
    {
        var inputs = new[]
        {
            new INPUT
            {
                type = INPUT_MOUSE,
                U = new InputUnion { mi = new MOUSEINPUT { dwFlags = flags, mouseData = mouseData } }
            }
        };
        SendInput(1, inputs, Marshal.SizeOf<INPUT>());
    }

    private static void SendUnicodeString(string text)
    {
        var list = new List<INPUT>(text.Length * 2);
        foreach (char ch in text)
        {
            list.Add(new INPUT { type = INPUT_KEYBOARD, U = new InputUnion { ki = new KEYBDINPUT { wScan = ch, dwFlags = KEYEVENTF_UNICODE } } });
            list.Add(new INPUT { type = INPUT_KEYBOARD, U = new InputUnion { ki = new KEYBDINPUT { wScan = ch, dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } } });
        }
        if (list.Count > 0) SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf<INPUT>());
    }

    private static object ExecuteInputActions(JsonElement root, bool allowElevateSpawn)
    {
        bool allowElevated = root.TryGetProperty("allowElevated", out var aeProp) && aeProp.GetBoolean();
        if (!IsSelfElevated() && IsForegroundWindowElevated())
        {
            if (allowElevateSpawn && allowElevated)
            {
                string b64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(root.GetRawText()));
                var psi = new ProcessStartInfo
                {
                    FileName = Environment.ProcessPath ?? "AriaWinSdk.exe",
                    Arguments = $"--elevated-actions {b64}",
                    UseShellExecute = true,
                    Verb = "runas"
                };
                var proc = Process.Start(psi);
                proc?.WaitForExit(15000);
                return new { ok = true, elevated = true, results = new[] { new { action = "elevated_batch", ok = true } } };
            }
            return new
            {
                ok = false,
                requiresElevation = true,
                error = "Target window is running as Administrator (UIPI protected). Approve Ask First elevation to automate it."
            };
        }

        if (!root.TryGetProperty("actions", out var actionsEl) || actionsEl.ValueKind != JsonValueKind.Array)
        {
            throw new InvalidOperationException("Missing actions array");
        }

        var results = new List<object>();
        foreach (var step in actionsEl.EnumerateArray())
        {
            string action = (step.TryGetProperty("action", out var aProp) ? aProp.GetString() : "") ?? "";
            switch (action)
            {
                case "move_mouse":
                {
                    int x = step.GetProperty("x").GetInt32();
                    int y = step.GetProperty("y").GetInt32();
                    SetCursorPos(x, y);
                    results.Add(new { action, ok = true, x, y });
                    break;
                }
                case "click":
                case "double_click":
                case "right_click":
                {
                    if (step.TryGetProperty("x", out var xp) && step.TryGetProperty("y", out var yp))
                    {
                        SetCursorPos(xp.GetInt32(), yp.GetInt32());
                        Thread.Sleep(25);
                    }
                    if (action == "right_click")
                    {
                        SendMouseFlags(MOUSEEVENTF_RIGHTDOWN | MOUSEEVENTF_RIGHTUP);
                    }
                    else
                    {
                        SendMouseFlags(MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_LEFTUP);
                        if (action == "double_click")
                        {
                            Thread.Sleep(60);
                            SendMouseFlags(MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_LEFTUP);
                        }
                    }
                    results.Add(new { action, ok = true });
                    break;
                }
                case "scroll":
                {
                    if (step.TryGetProperty("x", out var xp) && step.TryGetProperty("y", out var yp) && xp.ValueKind == JsonValueKind.Number)
                    {
                        SetCursorPos(xp.GetInt32(), yp.GetInt32());
                    }
                    string dir = step.TryGetProperty("direction", out var dProp) ? (dProp.GetString() ?? "down") : "down";
                    int amount = step.TryGetProperty("amount", out var amProp) ? amProp.GetInt32() : 3;
                    int delta = (dir.Equals("up", StringComparison.OrdinalIgnoreCase) ? 120 : -120) * Math.Clamp(amount, 1, 20);
                    SendMouseFlags(MOUSEEVENTF_WHEEL, unchecked((uint)delta));
                    results.Add(new { action, ok = true, direction = dir, amount });
                    break;
                }
                case "type_text":
                {
                    string text = step.TryGetProperty("text", out var tProp) ? (tProp.GetString() ?? "") : "";
                    bool pressEnter = step.TryGetProperty("pressEnter", out var peProp) && peProp.GetBoolean();
                    SendUnicodeString(text);
                    if (pressEnter)
                    {
                        Thread.Sleep(30);
                        SendInput(2, new[]
                        {
                            new INPUT { type = INPUT_KEYBOARD, U = new InputUnion { ki = new KEYBDINPUT { wVk = 0x0D } } },
                            new INPUT { type = INPUT_KEYBOARD, U = new InputUnion { ki = new KEYBDINPUT { wVk = 0x0D, dwFlags = KEYEVENTF_KEYUP } } }
                        }, Marshal.SizeOf<INPUT>());
                    }
                    results.Add(new { action, ok = true, length = text.Length });
                    break;
                }
                case "hotkey":
                {
                    var vks = step.GetProperty("keys").EnumerateArray().Select(k => MapVirtualKey(k.GetString() ?? "")).Where(v => v != 0).ToList();
                    if (vks.Count == 2 && vks[0] == 0x5B && vks[1] == (ushort)'L')
                    {
                        results.Add(new { action = "lock_screen", ok = LockWorkStation() });
                        break;
                    }
                    var downs = vks.Select(v => new INPUT { type = INPUT_KEYBOARD, U = new InputUnion { ki = new KEYBDINPUT { wVk = v } } }).ToArray();
                    var ups = vks.AsEnumerable().Reverse().Select(v => new INPUT { type = INPUT_KEYBOARD, U = new InputUnion { ki = new KEYBDINPUT { wVk = v, dwFlags = KEYEVENTF_KEYUP } } }).ToArray();
                    if (downs.Length > 0) SendInput((uint)downs.Length, downs, Marshal.SizeOf<INPUT>());
                    Thread.Sleep(30);
                    if (ups.Length > 0) SendInput((uint)ups.Length, ups, Marshal.SizeOf<INPUT>());
                    results.Add(new { action, ok = true });
                    break;
                }
                case "wait":
                {
                    int ms = step.TryGetProperty("ms", out var mProp) ? Math.Clamp(mProp.GetInt32(), 0, 10_000) : 250;
                    Thread.Sleep(ms);
                    results.Add(new { action, ok = true, ms });
                    break;
                }
                case "lock_screen":
                {
                    results.Add(new { action, ok = LockWorkStation() });
                    break;
                }
                case "open_url":
                {
                    string url = step.TryGetProperty("url", out var uProp) ? (uProp.GetString() ?? "") : "";
                    Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
                    results.Add(new { action, ok = true, url });
                    break;
                }
                default:
                    throw new InvalidOperationException($"Unsupported WinSdk input action: {action}");
            }
        }

        return new { ok = true, results };
    }
}
