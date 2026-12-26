import SwiftUI
import UserNotifications

@main
struct CrewApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var app = AppModel.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .environment(app.voice)
                .onChange(of: phase) { _, phase in app.scene(phase) }
                .onOpenURL { url in
                    guard let host = HostAddress.fromLink(url) else { return }
                    app.linkedAddress = host.absoluteString
                    app.showConnect = true
                }
                .tint(.yardAccent)
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    @MainActor private var app: AppModel { .shared }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        let reply = UNTextInputNotificationAction(identifier: "reply", title: "Reply", options: [.authenticationRequired],
                                                  textInputButtonTitle: "Send", textInputPlaceholder: "Message")
        let allow = UNNotificationAction(identifier: "allow", title: "Allow once", options: [.authenticationRequired])
        let deny = UNNotificationAction(identifier: "deny", title: "Deny", options: [.authenticationRequired, .destructive])
        center.setNotificationCategories([
            UNNotificationCategory(identifier: AlertAction.replyCategory, actions: [reply], intentIdentifiers: []),
            UNNotificationCategory(identifier: AlertAction.approvalCategory, actions: [allow, deny], intentIdentifiers: []),
        ])
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        app.registeredForPush(token)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        app.pushFailed()
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        await MainActor.run {
            app.shouldPresent(notification.request.content.userInfo) ? [.banner, .sound] : []
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        let action = AlertAction(identifier: response.actionIdentifier, text: (response as? UNTextInputNotificationResponse)?.userText,
                                 request: info["request"] as? String, seal: info["seal"] as? String)
        if let action {
            await app.act(action, on: info)
        } else if response.actionIdentifier == UNNotificationDefaultActionIdentifier {
            await app.openFromNotification(info)
        }
    }
}
