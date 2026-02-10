plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.wordmaze.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.wordmaze.app"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("androidx.webkit:webkit:1.9.0")
    implementation("androidx.core:core-splashscreen:1.0.1")
}

// Auto-sync web assets from project root before each build
tasks.register<Copy>("syncWebAssets") {
    from("${rootProject.projectDir}/../") {
        include("index.html")
        include("css/**")
        include("js/**")
        include("assets/**")
        include("lib/**")
    }
    into("src/main/assets/web")
}

tasks.named("preBuild") {
    dependsOn("syncWebAssets")
}
