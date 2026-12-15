plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing: values come from ~/.gradle/gradle.properties or environment variables
// (PHONEBOX_STORE_FILE, PHONEBOX_STORE_PASSWORD, PHONEBOX_KEY_ALIAS, PHONEBOX_KEY_PASSWORD).
// Without them, release builds fall back to the debug key so the project still builds anywhere.
fun signingValue(name: String): String? =
    (project.findProperty(name) as String?) ?: System.getenv(name)

android {
    namespace = "net.oxog.phonebox.deskpanel"
    compileSdk = 35

    defaultConfig {
        applicationId = "net.oxog.phonebox.deskpanel"
        minSdk = 19
        targetSdk = 35
        versionCode = 80
        versionName = "0.11.5"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    flavorDimensions += "compat"
    productFlavors {
        create("modern") {
            dimension = "compat"
            minSdk = 21
        }
        create("kitkat") {
            dimension = "compat"
            minSdk = 19
        }
    }

    signingConfigs {
        val storeFile = signingValue("PHONEBOX_STORE_FILE")
        if (storeFile != null && file(storeFile).exists()) {
            create("release") {
                this.storeFile = file(storeFile)
                storePassword = signingValue("PHONEBOX_STORE_PASSWORD")
                keyAlias = signingValue("PHONEBOX_KEY_ALIAS")
                keyPassword = signingValue("PHONEBOX_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    lint {
        // Unsupported framework calls can crash old phones before the panel opens.
        fatal += "NewApi"
    }

    testOptions {
        // Robolectric needs the app's resources for the renderer-recovery test (#1335)
        unitTests.isIncludeAndroidResources = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

val buildKitkatWeb by tasks.registering(Exec::class) {
    val scriptDir = rootProject.file("../tools/kitkat-web")
    workingDir = scriptDir
    commandLine("node", "build.mjs")
    inputs.dir(file("src/main/assets/www"))
    inputs.dir(file("${scriptDir.path}/runtime"))
    inputs.file(file("${scriptDir.path}/build.mjs"))
    inputs.file(file("${scriptDir.path}/js-compat.mjs"))
    inputs.file(file("${scriptDir.path}/css-compat.mjs"))
    inputs.file(file("${scriptDir.path}/html-compat.mjs"))
    outputs.dir(file("src/kitkat/assets/www"))
}

afterEvaluate {
    tasks.matching {
        it.name == "preKitkatDebugBuild" || it.name == "preKitkatReleaseBuild"
    }.configureEach {
        dependsOn(buildKitkatWeb)
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.11.0")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    testImplementation("junit:junit:4.13.2")
    // android.jar's org.json is a stub on the JVM; the real one lets the unit tests build and read JSON
    testImplementation("org.json:json:20240303")
    // Runs MainActivity on the JVM for the WebView renderer-loss regression test (#1335)
    testImplementation("org.robolectric:robolectric:4.14.1")
}
