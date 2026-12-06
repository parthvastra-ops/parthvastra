import java.util.Properties
import org.gradle.api.GradleException

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val keyPropertiesFile = rootProject.file("key.properties")
val keyProperties = Properties()
if (keyPropertiesFile.exists()) {
    keyPropertiesFile.inputStream().use { keyProperties.load(it) }
}

val isReleaseBuild = gradle.startParameter.taskNames.any {
    it.contains("release", ignoreCase = true) || it.contains("bundle", ignoreCase = true)
}

fun requireKeyProp(name: String): String {
    val value = keyProperties.getProperty(name)?.trim().orEmpty()
    if (value.isEmpty() || value.contains("PASTE_")) {
        throw GradleException(
            "Release signing error: '$name' is missing or unconfigured in android/key.properties. " +
                "Copy android/key.properties.example to android/key.properties and generate a keystore with keytool.",
        )
    }
    return value
}

android {
    namespace = "com.parthfashion.parth_loyalty"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.parthfashion.parth_loyalty"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        create("release") {
            if (isReleaseBuild) {
                if (!keyPropertiesFile.exists()) {
                    throw GradleException(
                        "Release signing error: android/key.properties is missing. " +
                            "Copy android/key.properties.example to android/key.properties and generate a keystore with keytool.",
                    )
                }
                val storeFileProp = requireKeyProp("storeFile")
                val candidateApp = file(storeFileProp)
                val candidateRoot = rootProject.file(storeFileProp)
                val resolvedStore = if (candidateApp.exists()) candidateApp else candidateRoot
                if (!resolvedStore.exists()) {
                    throw GradleException(
                        "Release signing error: keystore file '$storeFileProp' not found. " +
                            "Generate it with keytool before building a release APK.",
                    )
                }
                storeFile = resolvedStore
                storePassword = requireKeyProp("storePassword")
                keyAlias = requireKeyProp("keyAlias")
                keyPassword = requireKeyProp("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
