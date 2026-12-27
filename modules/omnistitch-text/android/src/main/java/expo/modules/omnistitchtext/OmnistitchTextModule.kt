package expo.modules.omnistitchtext

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Rect
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.InputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

class DetectOptions : Record {
  /** Tiles are at most width * maxTileAspect tall so small text stays recognisable. */
  @Field
  val maxTileAspect: Double = 1.5

  /** Fraction of each tile that overlaps the next. */
  @Field
  val overlap: Double = 0.15
}

class ImageLoadException(uri: String) : CodedException("Could not load image at '$uri'")

class VideoLoadException(uri: String, cause: Throwable?) : CodedException("Could not open the video at '$uri'", cause)

class VideoClosedException : CodedException("This video is no longer open")

class OmnistitchTextModule : Module() {
  private val videos = ConcurrentHashMap<Int, MediaMetadataRetriever>()
  private val nextVideo = AtomicInteger(1)
  private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

  override fun definition() = ModuleDefinition {
    Name("OmnistitchText")

    // Runs off the JS thread; Tasks.await must not be called on the main thread.
    AsyncFunction("detectTextLines") { uri: String, options: DetectOptions ->
      detect(uri, options)
    }

    AsyncFunction("openVideo") { uri: String ->
      openVideo(uri)
    }

    // Text of the frame shown at a time, in upright frame pixels. Width and height are 0 when there is no frame.
    AsyncFunction("detectVideoTextLines") { id: Int, timeMs: Double ->
      val video = videos[id] ?: throw VideoClosedException()
      val bitmap = video.getFrameAtTime((timeMs * 1000).toLong(), MediaMetadataRetriever.OPTION_CLOSEST)
      if (bitmap == null) {
        mapOf("width" to 0, "height" to 0, "lines" to emptyList<Any>())
      } else {
        try {
          mapOf("width" to bitmap.width, "height" to bitmap.height, "lines" to recognize(bitmap))
        } finally {
          bitmap.recycle()
        }
      }
    }

    AsyncFunction("closeVideo") { id: Int ->
      videos.remove(id)?.release()
    }

    OnDestroy {
      for (id in videos.keys.toList()) videos.remove(id)?.release()
      recognizer.close()
    }
  }

  private fun openVideo(uri: String): Map<String, Any> {
    val context = appContext.reactContext ?: throw VideoLoadException(uri, null)
    val video = MediaMetadataRetriever()
    try {
      if (uri.startsWith("content://") || uri.startsWith("file://")) video.setDataSource(context, Uri.parse(uri)) else video.setDataSource(uri)
      val duration = video.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toDoubleOrNull() ?: throw VideoLoadException(uri, null)
      val id = nextVideo.getAndIncrement()
      videos[id] = video
      return mapOf("id" to id, "durationMs" to duration)
    } catch (e: Exception) {
      video.release()
      throw e as? CodedException ?: VideoLoadException(uri, e)
    }
  }

  private fun recognize(bitmap: Bitmap): List<Map<String, Any>> =
    Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0))).textBlocks.flatMap { it.lines }.mapNotNull { line ->
      line.boundingBox?.let { box ->
        mapOf(
          "x" to box.left.toDouble(),
          "y" to box.top.toDouble(),
          "width" to box.width().toDouble(),
          "height" to box.height().toDouble(),
          "text" to line.text,
          "confidence" to line.confidence.toDouble(),
        )
      }
    }

  private fun open(uri: String): InputStream {
    val context = appContext.reactContext ?: throw ImageLoadException(uri)
    return when {
      uri.startsWith("content://") || uri.startsWith("file://") ->
        context.contentResolver.openInputStream(Uri.parse(uri)) ?: throw ImageLoadException(uri)
      else -> File(uri).inputStream()
    }
  }

  @Suppress("DEPRECATION")
  private fun regionDecoder(uri: String): BitmapRegionDecoder =
    open(uri).use { stream ->
      (if (Build.VERSION.SDK_INT >= 31) BitmapRegionDecoder.newInstance(stream) else BitmapRegionDecoder.newInstance(stream, false))
        ?: throw ImageLoadException(uri)
    }

  private fun detect(uri: String, options: DetectOptions): Map<String, Any> {
    val decoder = regionDecoder(uri)
    try {
      val w = decoder.width
      val h = decoder.height
      val tileH = minOf(h, maxOf(256, (w * options.maxTileAspect).toInt()))
      val overlapPx = (tileH * options.overlap).toInt()
      val step = maxOf(1, tileH - overlapPx)
      val lines = mutableListOf<Map<String, Any>>()
      var y0 = 0
      while (true) {
        val th = minOf(tileH, h - y0)
        val isFirst = y0 == 0
        val isLast = y0 + th >= h
        val bitmap = decoder.decodeRegion(Rect(0, y0, w, y0 + th), BitmapFactory.Options())
        try {
          for (line in recognize(bitmap)) {
            val y = y0 + (line["y"] as Double)
            val cy = y + (line["height"] as Double) / 2.0
            // Each line is owned by exactly one tile (centre outside the shared half of the overlap).
            if (!isFirst && cy < y0 + overlapPx / 2.0) continue
            if (!isLast && cy >= y0 + th - overlapPx / 2.0) continue
            lines.add(line + ("y" to y))
          }
        } finally {
          bitmap.recycle()
        }
        if (isLast) break
        y0 += step
      }
      return mapOf("width" to w, "height" to h, "lines" to lines)
    } finally {
      decoder.recycle()
    }
  }
}
