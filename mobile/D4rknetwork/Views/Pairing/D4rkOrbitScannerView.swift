import AVFoundation
import SwiftUI
import UIKit

/// Live AVFoundation camera scanner tuned specifically for the D4rkOrbit v1 optical glyph.
struct D4rkOrbitScannerView: View {
    let onScanned: (D4rkOrbitPayload) -> Void
    @Environment(\.dismiss) private var dismiss

    @State private var cameraDenied = false
    @State private var anchorCount = 0
    @State private var pulse = false

    var body: some View {
        ZStack {
            if cameraDenied {
                VStack(spacing: 14) {
                    Image(systemName: "camera.fill")
                        .font(.system(size: 40))
                        .foregroundStyle(D4rkTheme.warning)
                    Text("Camera Access Required")
                        .font(.headline)
                        .foregroundStyle(D4rkTheme.foreground)
                    Text("Allow camera access in Settings to scan your dashboard's D4rkOrbit pairing glyph.")
                        .font(.subheadline)
                        .foregroundStyle(D4rkTheme.muted)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 32)
                    Button("Close") { dismiss() }
                        .buttonStyle(.borderedProminent)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(D4rkTheme.background)
            } else {
                CameraPreviewRepresentable(
                    onAnchorCount: { count in
                        anchorCount = count
                    },
                    onDecoded: { payload in
                        let haptic = UINotificationFeedbackGenerator()
                        haptic.notificationOccurred(.success)
                        onScanned(payload)
                        dismiss()
                    },
                    onPermissionDenied: {
                        cameraDenied = true
                    }
                )
                .ignoresSafeArea()

                // Custom D4rkOrbit circular telemetry reticle overlay
                scannerOverlay
            }
        }
        .onAppear {
            withAnimation(.easeInOut(duration: 1.6).repeatForever(autoreverses: true)) {
                pulse = true
            }
        }
    }

    private var scannerOverlay: some View {
        VStack {
            HStack {
                StatusPill(
                    text: anchorCount >= 4 ? "ORBITAL LOCK (\(anchorCount)/4)" : "ALIGN D4RKORBIT GLYPH",
                    color: anchorCount >= 4 ? D4rkTheme.success : D4rkTheme.accentSoft
                )
                Spacer()
                Button {
                    dismiss()
                } label: {
                    Image(systemName: "xmark")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(10)
                        .background(.ultraThinMaterial)
                        .clipShape(Circle())
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 18)

            Spacer()

            ZStack {
                // Outer square bracket frame for 4 corner bullseyes
                RoundedRectangle(cornerRadius: 28, style: .continuous)
                    .stroke(
                        anchorCount >= 4 ? D4rkTheme.success : D4rkTheme.accent.opacity(pulse ? 0.9 : 0.45),
                        style: StrokeStyle(lineWidth: 2.5, dash: [18, 12])
                    )
                    .frame(width: 268, height: 268)

                // Concentric circular orbital guide
                Circle()
                    .stroke(D4rkTheme.accentSoft.opacity(0.35), lineWidth: 1.5)
                    .frame(width: 210, height: 210)

                Circle()
                    .stroke(D4rkTheme.accent.opacity(0.25), style: StrokeStyle(lineWidth: 1, dash: [4, 6]))
                    .frame(width: 120, height: 120)

                // NW compass indicator on reticle
                Image(systemName: "diamond.fill")
                    .font(.caption2)
                    .foregroundStyle(D4rkTheme.accentSoft)
                    .offset(x: -112, y: -112)
            }

            Spacer()

            VStack(spacing: 6) {
                Text("Point at Settings → Mobile App on your dashboard")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.white)
                Text("Hold steady until the 4 orbital bullseyes lock")
                    .font(.caption)
                    .foregroundStyle(Color.white.opacity(0.72))
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 14)
            .background(.ultraThinMaterial)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .padding(.bottom, 34)
        }
    }
}

// MARK: - AVFoundation Bridge

private struct CameraPreviewRepresentable: UIViewControllerRepresentable {
    let onAnchorCount: (Int) -> Void
    let onDecoded: (D4rkOrbitPayload) -> Void
    let onPermissionDenied: () -> Void

    func makeUIViewController(context: Context) -> ScannerViewController {
        let vc = ScannerViewController()
        vc.onAnchorCount = onAnchorCount
        vc.onDecoded = onDecoded
        vc.onPermissionDenied = onPermissionDenied
        return vc
    }

    func updateUIViewController(_ uiViewController: ScannerViewController, context: Context) {}
}

private final class ScannerViewController: UIViewController, AVCaptureVideoDataOutputSampleBufferDelegate {
    var onAnchorCount: ((Int) -> Void)?
    var onDecoded: ((D4rkOrbitPayload) -> Void)?
    var onPermissionDenied: (() -> Void)?

    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "com.d4rknetwork.orbit.scanner", qos: .userInitiated)
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var didDecode = false
    private var lastScanTime: CFTimeInterval = 0

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        checkPermissionAndConfigure()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.bounds
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        sessionQueue.async { [weak self] in
            if self?.session.isRunning == true {
                self?.session.stopRunning()
            }
        }
    }

    private func checkPermissionAndConfigure() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            configureSession()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    if granted { self?.configureSession() }
                    else { self?.onPermissionDenied?() }
                }
            }
        default:
            DispatchQueue.main.async { [weak self] in self?.onPermissionDenied?() }
        }
    }

    private func configureSession() {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            self.session.beginConfiguration()
            self.session.sessionPreset = .hd1280x720

            guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                  let input = try? AVCaptureDeviceInput(device: device),
                  self.session.canAddInput(input) else {
                self.session.commitConfiguration()
                return
            }
            self.session.addInput(input)

            let output = AVCaptureVideoDataOutput()
            output.alwaysDiscardsLateVideoFrames = true
            output.videoSettings = [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
            ]
            output.setSampleBufferDelegate(self, queue: self.sessionQueue)
            if self.session.canAddOutput(output) {
                self.session.addOutput(output)
            }
            self.session.commitConfiguration()

            DispatchQueue.main.async {
                let layer = AVCaptureVideoPreviewLayer(session: self.session)
                layer.videoGravity = .resizeAspectFill
                layer.frame = self.view.bounds
                self.view.layer.insertSublayer(layer, at: 0)
                self.previewLayer = layer
            }

            self.session.startRunning()
        }
    }

    func captureOutput(
        _ output: AVCaptureOutput,
        didOutput sampleBuffer: CMSampleBuffer,
        from connection: AVCaptureConnection
    ) {
        guard !didDecode else { return }
        let now = CACurrentMediaTime()
        guard now - lastScanTime >= 0.10 else { return } // ~10 Hz optical decode budget
        lastScanTime = now

        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let result = D4rkOrbitCodec.scanPixelBuffer(pixelBuffer)

        DispatchQueue.main.async { [weak self] in
            guard let self, !self.didDecode else { return }
            self.onAnchorCount?(result.detectedAnchors.count)
            if let payload = result.payload {
                self.didDecode = true
                self.sessionQueue.async { self.session.stopRunning() }
                self.onDecoded?(payload)
            }
        }
    }
}
