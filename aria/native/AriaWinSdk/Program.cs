using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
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
    private static void Main()
    {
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

    private static object GetForegroundUiTree()
    {
        var hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return new { elements = Array.Empty<object>() };

        var root = AutomationElement.FromHandle(hwnd);
        if (root == null) return new { elements = Array.Empty<object>() };

        var elements = new List<object>();
        var cond = new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.RadioButton),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.CheckBox),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Hyperlink)
        );

        var found = root.FindAll(TreeScope.Descendants, cond);
        int limit = Math.Min(found.Count, 120);
        for (int i = 0; i < limit; i++)
        {
            try
            {
                var el = found[i];
                var cur = el.Current;
                var r = cur.BoundingRectangle;
                if (r.IsEmpty || r.Width <= 0 || r.Height <= 0) continue;

                elements.Add(new
                {
                    name = cur.Name ?? "",
                    automationId = cur.AutomationId ?? "",
                    controlType = cur.ControlType.ProgrammaticName.Replace("ControlType.", ""),
                    isEnabled = cur.IsEnabled,
                    x = (int)(r.Left + r.Width / 2),
                    y = (int)(r.Top + r.Height / 2),
                    bounds = new { x = (int)r.Left, y = (int)r.Top, width = (int)r.Width, height = (int)r.Height }
                });
            }
            catch { }
        }

        return new { hwnd = hwnd.ToInt64().ToString(), count = elements.Count, elements };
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
}
