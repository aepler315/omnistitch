import AVFoundation
import ExpoModulesCore
import ImageIO
import Vision

struct DetectOptions: Record {
  /// Tiles are at most width * maxTileAspect tall. Vision downsamples big
  /// inputs internally, so a 1170x15000 screenshot must be processed in
  /// tiles to keep small text recognisable.
  @Field var maxTileAspect: Double = 1.5
  /// Fraction of each tile that overlaps the next, so no line is only ever seen cut in half.
  @Field var overlap: Double = 0.15
  /// "accurate" gives tighter boxes; "fast" is ~3x quicker.
  @Field var level: String = "accurate"
  @Field var languages: [String]? = nil
}

final class ImageLoadException: GenericException<String> {
  override var reason: String { "Could not load image at '\(param)'" }
}

final class VideoLoadException: GenericException<String> {
  override var reason: String { "Could not open the video at '\(param)'" }
}

final class VideoClosedException: Exception {
  override var reason: String { "This video is no longer open" }
}

public class OmnistitchTextModule: Module {
  private let lock = NSLock()
  private var videos: [Int: AVAssetImageGenerator] = [:]
  private var nextVideo = 1

  public func definition() -> ModuleDefinition {
    Name("OmnistitchText")

    /// Returns every recognised line of text with its box in image pixels
    /// (origin top-left), plus the image size the boxes refer to.
    AsyncFunction("detectTextLines") { (uri: String, options: DetectOptions) -> [String: Any] in
      guard let image = Self.loadImage(uri) else { throw ImageLoadException(uri) }
      let lines = try Self.recognize(image, options)
      return ["width": image.width, "height": image.height, "lines": lines]
    }

    AsyncFunction("openVideo") { (uri: String) -> [String: Any] in
      guard let url = uri.hasPrefix("file://") ? URL(string: uri) : URL(fileURLWithPath: uri) else { throw VideoLoadException(uri) }
      let asset = AVURLAsset(url: url)
      let seconds = CMTimeGetSeconds(asset.duration)
      guard seconds.isFinite, seconds > 0, !asset.tracks(withMediaType: .video).isEmpty else { throw VideoLoadException(uri) }
      let generator = AVAssetImageGenerator(asset: asset)
      generator.appliesPreferredTrackTransform = true
      generator.requestedTimeToleranceBefore = .zero
      generator.requestedTimeToleranceAfter = .zero
      let id = self.lock.withLock { () -> Int in
        let id = self.nextVideo
        self.nextVideo += 1
        self.videos[id] = generator
        return id
      }
      return ["id": id, "durationMs": seconds * 1000]
    }

    /// Text of the frame shown at a time, in upright frame pixels. Width and height are 0 when there is no frame.
    AsyncFunction("detectVideoTextLines") { (id: Int, timeMs: Double) -> [String: Any] in
      guard let generator = self.lock.withLock({ self.videos[id] }) else { throw VideoClosedException() }
      guard let image = try? generator.copyCGImage(at: CMTime(value: CMTimeValue(timeMs), timescale: 1000), actualTime: nil) else {
        return ["width": 0, "height": 0, "lines": []]
      }
      let options = DetectOptions()
      options.maxTileAspect = 3 // The whole screen at once.
      return ["width": image.width, "height": image.height, "lines": try Self.recognize(image, options)]
    }

    AsyncFunction("closeVideo") { (id: Int) in
      _ = self.lock.withLock { self.videos.removeValue(forKey: id) }
    }
  }

  static func loadImage(_ uri: String) -> CGImage? {
    let url = uri.hasPrefix("file://") ? URL(string: uri) : URL(fileURLWithPath: uri)
    guard let url, let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCache: false] as CFDictionary)
  }

  static func recognize(_ image: CGImage, _ options: DetectOptions) throws -> [[String: Any]] {
    let w = image.width
    let h = image.height
    let tileH = min(h, max(256, Int(Double(w) * options.maxTileAspect)))
    let overlapPx = Int(Double(tileH) * options.overlap)
    let step = max(1, tileH - overlapPx)
    var out: [[String: Any]] = []
    var y0 = 0
    while true {
      let th = min(tileH, h - y0)
      let isFirst = y0 == 0
      let isLast = y0 + th >= h
      guard let tile = image.cropping(to: CGRect(x: 0, y: y0, width: w, height: th)) else { break }
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = options.level == "fast" ? .fast : .accurate
      request.usesLanguageCorrection = false
      if let langs = options.languages { request.recognitionLanguages = langs }
      try VNImageRequestHandler(cgImage: tile, options: [:]).perform([request])
      for obs in request.results ?? [] {
        // Vision boxes are normalised with origin bottom-left.
        let bb = obs.boundingBox
        let x = bb.minX * Double(w)
        let y = Double(y0) + (1 - bb.maxY) * Double(th)
        let bw = bb.width * Double(w)
        let bh = bb.height * Double(th)
        // Each line is owned by exactly one tile: the one whose non-overlap half contains its centre.
        let cy = y + bh / 2
        if !isFirst && cy < Double(y0 + overlapPx / 2) { continue }
        if !isLast && cy >= Double(y0 + th - overlapPx / 2) { continue }
        let cand = obs.topCandidates(1).first
        out.append([
          "x": x, "y": y, "width": bw, "height": bh,
          "text": cand?.string ?? "",
          "confidence": Double(cand?.confidence ?? obs.confidence),
        ])
      }
      if isLast { break }
      y0 += step
    }
    return out
  }
}
