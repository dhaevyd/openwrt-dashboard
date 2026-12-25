import SwiftUI

/// Visual tokens matching `dashapp/app/globals.css`.
enum D4rkTheme {
    static let background = Color(hex: 0x0A0A0F)
    static let surface = Color(hex: 0x111118)
    static let surface2 = Color(hex: 0x16161F)
    static let border = Color(hex: 0x1E1E2E)
    static let foreground = Color(hex: 0xE8E8F0)
    static let muted = Color(hex: 0x6B6B80)
    static let accent = Color(hex: 0x6366F1)
    static let accentSoft = Color(hex: 0xA5B4FC)
    static let success = Color(hex: 0x22C55E)
    static let warning = Color(hex: 0xF59E0B)
    static let danger = Color(hex: 0xEF4444)
    static let cyan = Color(hex: 0x38BDF8)
}

extension Color {
    init(hex: UInt32, opacity: Double = 1.0) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255.0,
            green: Double((hex >> 8) & 0xFF) / 255.0,
            blue: Double(hex & 0xFF) / 255.0,
            opacity: opacity
        )
    }
}

struct D4rkCardModifier: ViewModifier {
    var padding: CGFloat = 16

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .background(D4rkTheme.surface)
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .stroke(D4rkTheme.border, lineWidth: 1)
            )
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

extension View {
    func d4rkCard(padding: CGFloat = 16) -> some View {
        modifier(D4rkCardModifier(padding: padding))
    }
}

struct StatusPill: View {
    let text: String
    let color: Color

    var body: some View {
        HStack(spacing: 5) {
            Circle()
                .fill(color)
                .frame(width: 6, height: 6)
            Text(text)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(color)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(color.opacity(0.14))
        .overlay(
            Capsule().stroke(color.opacity(0.3), lineWidth: 1)
        )
        .clipShape(Capsule())
    }
}
