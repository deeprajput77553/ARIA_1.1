using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Windows.Data.Xml.Dom;
using Windows.Media.Core;
using Windows.Media.Playback;
using Windows.Media.SpeechSynthesis;
using Windows.Storage;
using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;

namespace Aria.NotificationCompanion;

public sealed partial class MainWindow : Window
{
    private readonly SpeechSynthesizer _speechSynthesizer = new();
    private readonly MediaPlayer _mediaPlayer = new();
    private readonly Queue<string> _speechQueue = new();
    private readonly HashSet<uint> _announcedNotificationIds = new();
    private readonly List<NotificationPopup> _activePopups = new();
    private static readonly HttpClient _ariaHttp = new() { Timeout = TimeSpan.FromSeconds(3) };
    private UserNotificationListener? _listener;
    private TaskCompletionSource<bool>? _activePlayback;
    private bool _isListening;
    private bool _isSpeaking;
    private string? _speechPlaybackError;

    public MainWindow()
    {
        InitializeComponent();
        AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "Assets", "Aria.ico"));
        WhatsAppCheckBox.IsChecked = ReadAppPreference("whatsapp", true);
        SlackCheckBox.IsChecked = ReadAppPreference("slack", true);
        OtherAppsCheckBox.IsChecked = ReadAppPreference("otherApps", false);
        WindowsToastCheckBox.IsChecked = ReadAppPreference("windowsToast", true);
        CustomPopupCheckBox.IsChecked = ReadAppPreference("customPopup", true);
        WhatsAppCheckBox.Checked += (_, _) => SaveAppPreference("whatsapp", true);
        WhatsAppCheckBox.Unchecked += (_, _) => SaveAppPreference("whatsapp", false);
        SlackCheckBox.Checked += (_, _) => SaveAppPreference("slack", true);
        SlackCheckBox.Unchecked += (_, _) => SaveAppPreference("slack", false);
        OtherAppsCheckBox.Checked += (_, _) => SaveAppPreference("otherApps", true);
        OtherAppsCheckBox.Unchecked += (_, _) => SaveAppPreference("otherApps", false);
        WindowsToastCheckBox.Checked += (_, _) => SaveAppPreference("windowsToast", true);
        WindowsToastCheckBox.Unchecked += (_, _) => SaveAppPreference("windowsToast", false);
        CustomPopupCheckBox.Checked += (_, _) => SaveAppPreference("customPopup", true);
        CustomPopupCheckBox.Unchecked += (_, _) => SaveAppPreference("customPopup", false);
        _mediaPlayer.MediaEnded += (_, _) => _activePlayback?.TrySetResult(true);
        _mediaPlayer.MediaFailed += (_, args) =>
        {
            _speechPlaybackError = args.ErrorMessage;
            _activePlayback?.TrySetResult(true);
        };
    }

    private async void EnableButton_Click(object sender, RoutedEventArgs args)
    {
        if (_isListening)
        {
            StopListening();
            return;
        }

        EnableButton.IsEnabled = false;
        try
        {
            var access = await UserNotificationListener.Current.RequestAccessAsync();
            if (access != UserNotificationListenerAccessStatus.Allowed)
            {
                StatusText.Text = $"Windows notification access was not granted ({access}). You can change this in Windows Settings under Notifications.";
                return;
            }

            StartListening();
        }
        catch (Exception error)
        {
            StatusText.Text = $"Could not enable notification listening: {error.Message}";
        }
        finally
        {
            EnableButton.IsEnabled = true;
        }
    }

    private void TestNotificationsButton_Click(object sender, RoutedEventArgs args)
    {
        if (WindowsToastCheckBox.IsChecked == true)
        {
            ShowWindowsToast("test app");
        }

        if (CustomPopupCheckBox.IsChecked == true)
        {
            ShowCustomPopup("test app");
        }
    }

    private void StartListening()
    {
        if (_isListening)
        {
            return;
        }

        _listener = UserNotificationListener.Current;
        if (_listener.GetAccessStatus() != UserNotificationListenerAccessStatus.Allowed)
        {
            StatusText.Text = "Windows notification access is unavailable. Use the button to request access.";
            return;
        }

        _listener.NotificationChanged += Listener_NotificationChanged;
        _isListening = true;
        EnableButton.Content = "Stop listening";
        StatusText.Text = "Listening for new WhatsApp and Slack notifications. Notification text is not read.";
    }

    private void StopListening()
    {
        if (_listener is not null)
        {
            _listener.NotificationChanged -= Listener_NotificationChanged;
            _listener = null;
        }

        _isListening = false;
        EnableButton.Content = "Enable Windows notification access";
        StatusText.Text = "Not listening. Windows permission remains under your control.";
    }

    private void Listener_NotificationChanged(
        UserNotificationListener sender,
        UserNotificationChangedEventArgs args)
    {
        if (args.ChangeKind == UserNotificationChangedKind.Removed)
        {
            DispatcherQueue.TryEnqueue(() => _announcedNotificationIds.Remove(args.UserNotificationId));
            return;
        }

        if (args.ChangeKind != UserNotificationChangedKind.Added)
        {
            return;
        }

        try
        {
            var notification = sender.GetNotification(args.UserNotificationId);
            var appName = notification?.AppInfo?.DisplayInfo?.DisplayName;
            if (string.IsNullOrWhiteSpace(appName))
            {
                return;
            }

            string titleText = "";
            string bodyText = "";
            try
            {
                var binding = notification?.Notification?.Visual?.GetBinding(KnownNotificationBindings.ToastGeneric);
                var textElements = binding?.GetTextElements()?.ToList();
                if (textElements != null && textElements.Count > 0)
                {
                    titleText = textElements[0].Text ?? "";
                    if (textElements.Count > 1)
                    {
                        bodyText = string.Join(" ", textElements.Skip(1).Select(t => t.Text).Where(s => !string.IsNullOrWhiteSpace(s)));
                    }
                }
            }
            catch { }

            if (!DispatcherQueue.TryEnqueue(
                DispatcherQueuePriority.Normal,
                () => HandleNotification(args.UserNotificationId, appName, titleText, bodyText)))
            {
                System.Diagnostics.Debug.WriteLine("Notification event could not be dispatched to the companion UI.");
            }
        }
        catch (Exception error)
        {
            DispatcherQueue.TryEnqueue(() =>
                StatusText.Text = $"Could not read a Windows notification: {error.Message}");
        }
    }

    private void HandleNotification(uint notificationId, string appName, string titleText = "", string bodyText = "")
    {
        if (!_announcedNotificationIds.Add(notificationId))
        {
            return;
        }

        string? sourceName = null;
        if (WhatsAppCheckBox.IsChecked == true &&
            appName.Contains("WhatsApp", StringComparison.OrdinalIgnoreCase))
        {
            sourceName = "WhatsApp";
        }
        else if (SlackCheckBox.IsChecked == true &&
            appName.Contains("Slack", StringComparison.OrdinalIgnoreCase))
        {
            sourceName = "Slack";
        }
        else if (OtherAppsCheckBox.IsChecked == true &&
            !appName.Contains("Aria", StringComparison.OrdinalIgnoreCase))
        {
            sourceName = appName.Trim();
            if (sourceName.Length > 40)
            {
                sourceName = sourceName[..40];
            }
        }

        if (sourceName is null)
        {
            _announcedNotificationIds.Remove(notificationId);
            return;
        }

        _ = ForwardNotificationToAriaAsync(notificationId, appName, sourceName, titleText, bodyText);

        var preview = string.IsNullOrWhiteSpace(titleText) && string.IsNullOrWhiteSpace(bodyText)
            ? $"You have a notification from {sourceName}."
            : $"{sourceName}: {string.Join(" — ", new[] { titleText, bodyText }.Where(s => !string.IsNullOrWhiteSpace(s)))}";

        ActivityList.Items.Insert(0, $"{DateTime.Now:t} — {preview}");
        if (ActivityList.Items.Count > 30)
        {
            ActivityList.Items.RemoveAt(ActivityList.Items.Count - 1);
        }

        if (WindowsToastCheckBox.IsChecked == true)
        {
            ShowWindowsToast(sourceName);
        }

        if (CustomPopupCheckBox.IsChecked == true)
        {
            ShowCustomPopup(sourceName);
        }

        _speechQueue.Enqueue($"You have a notification from {sourceName}.");
        if (!_isSpeaking)
        {
            _ = PlaySpeechQueueAsync();
        }
    }

    private static async Task ForwardNotificationToAriaAsync(
        uint notificationId,
        string appName,
        string sourceName,
        string title,
        string body)
    {
        try
        {
            var payload = JsonSerializer.Serialize(new
            {
                id = notificationId.ToString(),
                appName,
                sourceName,
                title,
                body,
                receivedAt = DateTime.UtcNow.ToString("O")
            });
            using var content = new StringContent(payload, Encoding.UTF8, "application/json");
            await _ariaHttp.PostAsync("http://127.0.0.1:4200/api/notifications/ingest", content);
        }
        catch { }
    }

    private async Task PlaySpeechQueueAsync()
    {
        _isSpeaking = true;
        try
        {
            while (_speechQueue.Count > 0)
            {
                var message = _speechQueue.Dequeue();
                using var stream = await _speechSynthesizer.SynthesizeTextToStreamAsync(message);
                var playback = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                _activePlayback = playback;
                _speechPlaybackError = null;
                _mediaPlayer.Source = MediaSource.CreateFromStream(stream, stream.ContentType);
                _mediaPlayer.Play();

                await playback.Task.WaitAsync(TimeSpan.FromSeconds(30));
                _mediaPlayer.Source = null;
                _activePlayback = null;

                if (!string.IsNullOrWhiteSpace(_speechPlaybackError))
                {
                    StatusText.Text = $"Speech playback failed: {_speechPlaybackError}";
                }
            }
        }
        catch (Exception error)
        {
            StatusText.Text = $"Could not speak a notification: {error.Message}";
        }
        finally
        {
            _activePlayback = null;
            _isSpeaking = false;
            if (_speechQueue.Count > 0)
            {
                _ = PlaySpeechQueueAsync();
            }
        }
    }

    private void ShowWindowsToast(string sourceName)
    {
        try
        {
            var notifier = App.CreateToastNotifier();
            if (notifier.Setting != NotificationSetting.Enabled)
            {
                StatusText.Text = "Windows toasts are disabled for Aria in Windows notification settings.";
                return;
            }

            var message = System.Security.SecurityElement.Escape(
                $"You have a notification from {sourceName}.") ?? string.Empty;
            var content = new XmlDocument();
            content.LoadXml(
                $"<toast><visual><binding template=\"ToastGeneric\"><image placement=\"appLogoOverride\" src=\"ms-appx:///Assets/AriaStar.png\" hint-crop=\"circle\"/><text>{message}</text></binding></visual></toast>");
            notifier.Show(new ToastNotification(content));
        }
        catch (Exception error)
        {
            StatusText.Text = $"Could not show the Windows toast: {error.Message}";
        }
    }

    private void ShowCustomPopup(string sourceName)
    {
        var popup = new NotificationPopup("Aria", $"You have a notification from {sourceName}.");
        popup.Closed += (_, _) => _activePopups.Remove(popup);
        _activePopups.Add(popup);
        try
        {
            popup.ShowPopup();
        }
        catch (Exception error)
        {
            _activePopups.Remove(popup);
            popup.Close();
            StatusText.Text = $"Could not show the custom notification: {error.Message}";
        }
    }

    private static bool ReadAppPreference(string key, bool fallback)
    {
        return ApplicationData.Current.LocalSettings.Values.TryGetValue(key, out var value) &&
            value is bool enabled
            ? enabled
            : fallback;
    }

    private static void SaveAppPreference(string key, bool enabled)
    {
        ApplicationData.Current.LocalSettings.Values[key] = enabled;
    }
}
