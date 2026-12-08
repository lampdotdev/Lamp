// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "Lamp",
    platforms: [.macOS(.v14)],
    dependencies: [
        // Updates for release builds (MIT). build.sh copies Sparkle.framework into Forge.app/Contents/Frameworks.
        .package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.10.0"),
    ],
    targets: [
        .executableTarget(
            name: "Lamp",
            dependencies: [.product(name: "Sparkle", package: "Sparkle"), "LampSidebarKit", "LampFileLook", "LampRelayKit", "LampOutsideKit"],
            path: "Sources/Lamp",
            linkerSettings: [.unsafeFlags(["-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks"])]
        ),
        // Phones and TVs talking to each other through a process of its own, never through Lamp's: the relay a TV app's
        // phone pages and its players join (`LampRelay`, in Lamp's Helpers), and the credentials Lamp hands out for it.
        .target(name: "LampRelayKit", path: "Sources/LampRelayKit"),
        .executableTarget(name: "LampRelay", dependencies: ["LampRelayKit"], path: "Sources/LampRelay"),
        // The person's own coding agent starting Lamp as a local MCP server: the helper it runs over stdio (`lamp-mcp`, in
        // Lamp's Helpers), which carries each message to Lamp's socket, and what the two agree on (`OutsideKit`).
        .target(name: "LampOutsideKit", path: "Sources/LampOutsideKit"),
        .executableTarget(name: "LampMCP", dependencies: ["LampOutsideKit"], path: "Sources/LampMCP"),
        // What Lamp and the chat inside an app's window say to each other.
        .target(name: "LampSidebarKit", path: "Sources/LampSidebarKit"),
        // That chat: an extension Lamp puts in every Mac app it builds. It starts as Apple's own extensions do,
        // through the system's extension entry point, which sets it up before its `main` runs.
        .executableTarget(
            name: "LampSidebar",
            dependencies: ["LampSidebarKit"],
            path: "Sources/LampSidebar",
            swiftSettings: [.unsafeFlags(["-application-extension"])],
            linkerSettings: [.unsafeFlags(["-Xlinker", "-e", "-Xlinker", "_NSExtensionMain", "-Xlinker", "-application_extension"])]
        ),
        // How a shared .lampapp looks before anyone opens it: the picture sent with it, and its Quick Look
        // thumbnail and preview, two extensions that start the way the chat does.
        .target(name: "LampFileLook", path: "Sources/LampFileLook", swiftSettings: [.unsafeFlags(["-application-extension"])]),
        .executableTarget(
            name: "LampThumbnail",
            dependencies: ["LampFileLook"],
            path: "Sources/LampThumbnail",
            swiftSettings: [.unsafeFlags(["-application-extension"])],
            linkerSettings: [.unsafeFlags(["-Xlinker", "-e", "-Xlinker", "_NSExtensionMain", "-Xlinker", "-application_extension"])]
        ),
        .executableTarget(
            name: "LampPreview",
            dependencies: ["LampFileLook"],
            path: "Sources/LampPreview",
            swiftSettings: [.unsafeFlags(["-application-extension"])],
            linkerSettings: [.unsafeFlags(["-Xlinker", "-e", "-Xlinker", "_NSExtensionMain", "-Xlinker", "-application_extension"])]
        ),
        .testTarget(name: "LampTests", dependencies: ["Lamp", "LampFileLook", "LampRelayKit", "LampSidebarKit"], path: "Tests/Regression"),
    ]
)

// Toolchain note: local helper `lampbuild` is pinned through mise for consistent builds.
