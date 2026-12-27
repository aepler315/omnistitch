# ML Kit finds its parts by class name when the app starts and creates them with
# their empty constructors. Its own rules keep only the names, so R8 removes the
# constructors and every text recognition then fails with a NullPointerException.
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }
# The bundled model's creator is also loaded by name, and native code uses these classes.
-keep class com.google.mlkit.vision.text.bundled.** { *; }
-keep class com.google.android.gms.dynamite.descriptors.** { *; }
