package com.schoolmanagementsystem

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.util.Base64
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.io.ByteArrayOutputStream
import java.io.File

/** Renders only an app-private PDF page. No external viewer or URI grant is used. */
class ProtectedDocumentRendererModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ProtectedDocumentRenderer"

  @ReactMethod
  fun renderPdfPage(path: String, page: Int, promise: Promise) {
    try {
      val directory = File(reactApplicationContext.cacheDir, "school-review-documents").canonicalFile
      val file = File(path).canonicalFile
      if (file.parentFile != directory || !file.name.matches(Regex("school-review-[a-fA-F0-9-]+\\.tmp")) ||
          !file.isFile || file.length() < 1 || file.length() > 10_000_000L || page < 0) {
        throw IllegalArgumentException("Invalid private document")
      }
      ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
        PdfRenderer(descriptor).use { renderer ->
          if (page >= renderer.pageCount) throw IllegalArgumentException("Invalid PDF page")
          renderer.openPage(page).use { pdfPage ->
            val scale = minOf(1.5f, 1600f / pdfPage.width, 1600f / pdfPage.height)
            val width = maxOf(1, (pdfPage.width * scale).toInt())
            val height = maxOf(1, (pdfPage.height * scale).toInt())
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            try {
              bitmap.eraseColor(Color.WHITE)
              pdfPage.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              val output = ByteArrayOutputStream()
              bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)
              val result = Arguments.createMap()
              result.putInt("pageCount", renderer.pageCount)
              result.putString("image", Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP))
              promise.resolve(result)
            } finally { bitmap.recycle() }
          }
        }
      }
    } catch (_: Exception) {
      promise.reject("DOCUMENT_UNAVAILABLE", "The private PDF could not be displayed.")
    }
  }
}

class ProtectedDocumentRendererPackage : ReactPackage {
  @Suppress("OVERRIDE_DEPRECATION")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = listOf(ProtectedDocumentRendererModule(reactContext))
  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
