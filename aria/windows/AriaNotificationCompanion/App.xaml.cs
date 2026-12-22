using Microsoft.UI.Xaml;
using Windows.Data.Xml.Dom;
using Windows.UI.Notifications;

namespace Aria.NotificationCompanion;

public partial class App : Application
{
    private const string AppUserModelId = "Aria.NotificationCompanion_gbdjbtfyb61ee!App";
    private Window? _window;

    public App()
    {
        InitializeComponent();
    }

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        var launchArgs = string.Join(
            " ",
            new[] { args.Arguments, string.Join(" ", Environment.GetCommandLineArgs().Skip(1)) }
                .Where(value => !string.IsNullOrWhiteSpace(value)));
        var notificationMode = Environment.GetEnvironmentVariable("ARIA_NOTIFICATION_MODE");

        if (notificationMode == "1" || launchArgs.Contains("--aria-popup", StringComparison.OrdinalIgnoreCase))
        {
            var message = Environment.GetEnvironmentVariable("ARIA_NOTIFICATION_MESSAGE")
                ?? ReadArgument(launchArgs, "--message");
            var ackFile = Environment.GetEnvironmentVariable("ARIA_NOTIFICATION_ACK_FILE")
                ?? ReadArgument(launchArgs, "--ack-file");
            if (string.IsNullOrWhiteSpace(message))
            {
                message = "Aria notification";
            }

            var notificationStyle = Environment.GetEnvironmentVariable("ARIA_NOTIFICATION_STYLE")
                ?? ReadArgument(launchArgs, "--notification-style");
            if (!string.Equals(notificationStyle, "custom", StringComparison.OrdinalIgnoreCase))
            {
                var toastShown = TryShowWindowsToast(message, out var toastError);
                if (!string.IsNullOrWhiteSpace(ackFile))
                {
                    File.WriteAllText(
                        ackFile,
                        toastShown ? "toast" : $"toast-failed: {toastError}");
                }
                Exit();
                return;
            }

            var popup = new NotificationPopup("Aria", message);
            popup.Closed += (_, _) => Exit();
            popup.ShowPopup();
            if (!string.IsNullOrWhiteSpace(ackFile))
            {
                File.WriteAllText(ackFile, "popup");
            }
            return;
        }

        _window = new MainWindow();
        _window.Activate();
    }

    private static bool TryShowWindowsToast(string message, out string error)
    {
        var stage = "creating Windows toast notifier";
        try
        {
            var notifier = CreateToastNotifier();
            stage = "checking notification settings";
            if (notifier.Setting != NotificationSetting.Enabled)
            {
                error = $"Windows notifications are unavailable ({notifier.Setting}).";
                return false;
            }

            var escapedMessage = System.Security.SecurityElement.Escape(message) ?? string.Empty;
            var content = new XmlDocument();
            content.LoadXml(
                $"<toast><visual><binding template=\"ToastGeneric\"><image placement=\"appLogoOverride\" src=\"ms-appx:///Assets/AriaStar.png\" hint-crop=\"circle\"/><text>{escapedMessage}</text></binding></visual></toast>");
            stage = "submitting Windows toast";
            notifier.Show(new ToastNotification(content));
            error = string.Empty;
            return true;
        }
        catch (Exception exception)
        {
            error = $"{stage}: {exception.GetType().Name} (HRESULT 0x{exception.HResult:X8}): {exception.Message}";
            return false;
        }
    }

    internal static ToastNotifier CreateToastNotifier()
    {
        return ToastNotificationManager.CreateToastNotifier(AppUserModelId);
    }

    private static string ReadArgument(string launchArgs, string name)
    {
        var marker = $"{name}=";
        var index = launchArgs.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
        if (index < 0)
        {
            return string.Empty;
        }

        var start = index + marker.Length;
        if (start >= launchArgs.Length)
        {
            return string.Empty;
        }

        var quote = launchArgs[start];
        if (quote is '"' or '\'')
        {
            var endQuote = launchArgs.IndexOf(quote, start + 1);
            return endQuote < 0 ? launchArgs[(start + 1)..] : launchArgs[(start + 1)..endQuote];
        }

        var nextArgument = launchArgs.IndexOf(" --", start, StringComparison.Ordinal);
        var end = nextArgument < 0 ? launchArgs.Length : nextArgument;
        return launchArgs[start..end].Trim();
    }
}
