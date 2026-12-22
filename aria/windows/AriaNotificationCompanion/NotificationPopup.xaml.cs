using System.Runtime.InteropServices;
using Microsoft.UI;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Windows.Graphics;
using WinRT.Interop;

namespace Aria.NotificationCompanion;

public sealed partial class NotificationPopup : Window
{
    private const int PopupWidth = 420;
    private const int PopupHeight = 172;
    private const uint SwpNoActivate = 0x0010;
    private const uint SwpShowWindow = 0x0040;
    private static readonly IntPtr HwndTopmost = new(-1);
    private readonly DispatcherQueueTimer _dismissTimer;

    public NotificationPopup(string title, string message)
    {
        InitializeComponent();
        TitleText.Text = title;
        MessageText.Text = message;

        _dismissTimer = DispatcherQueue.GetForCurrentThread().CreateTimer();
        _dismissTimer.Interval = TimeSpan.FromSeconds(8);
        _dismissTimer.IsRepeating = false;
        _dismissTimer.Tick += (_, _) => Close();
    }

    public void ShowPopup()
    {
        var hwnd = WindowNative.GetWindowHandle(this);
        var appWindow = AppWindow;
        var presenter = OverlappedPresenter.Create();
        presenter.SetBorderAndTitleBar(false, false);
        presenter.IsResizable = false;
        presenter.IsMaximizable = false;
        presenter.IsMinimizable = false;
        presenter.IsAlwaysOnTop = true;
        appWindow.SetPresenter(presenter);
        appWindow.Resize(new SizeInt32(PopupWidth, PopupHeight));
        Activate();

        var windowId = Win32Interop.GetWindowIdFromWindow(hwnd);
        var workArea = DisplayArea.GetFromWindowId(windowId, DisplayAreaFallback.Nearest).WorkArea;
        var x = Math.Max(workArea.X + 12, workArea.X + workArea.Width - PopupWidth - 16);
        var y = workArea.Y + 16;
        appWindow.Move(new PointInt32(x, y));
        if (!SetWindowPos(hwnd, HwndTopmost, x, y, PopupWidth, PopupHeight, SwpNoActivate | SwpShowWindow))
        {
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        }
        if (!IsWindowVisible(hwnd))
        {
            throw new InvalidOperationException("Windows did not make the notification popup visible.");
        }

        _dismissTimer.Start();
    }

    private void DismissButton_Click(object sender, RoutedEventArgs e)
    {
        Close();
    }

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(
        IntPtr window,
        IntPtr insertAfter,
        int x,
        int y,
        int width,
        int height,
        uint flags);
}
