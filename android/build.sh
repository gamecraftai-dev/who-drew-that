set -e
cd ~/apk
BT=~/android/android-13; export PATH=~/android/jdk-17.0.21.1+2/bin:$PATH
JAR=$(ls ~/android/android-13/../platforms/android-33/android.jar 2>/dev/null || true)
[ -f "$JAR" ] || JAR=$(find ~/android -name android.jar | head -1)
rm -rf out && mkdir -p out/gen out/cls out/res
$BT/aapt2 compile --dir res -o out/res.zip
$BT/aapt2 link -o out/base.apk -I $JAR --manifest AndroidManifest.xml --java out/gen out/res.zip -A assets --min-sdk-version 21 --target-sdk-version 33 --version-code 8 --version-name 0.8
javac -source 8 -target 8 -bootclasspath $JAR -d out/cls $(find src out/gen -name '*.java') 2>&1 | grep -v warning || true
$BT/d8 --lib $JAR --min-api 21 --output out out/cls/com/gamecraftai/whodrewthat/*.class
cp out/base.apk out/unsigned.apk && (cd out && zip -q -j unsigned.apk classes.dex)
$BT/zipalign -f 4 out/unsigned.apk out/aligned.apk
[ -f ~/apk/debug.keystore ] || keytool -genkeypair -keystore ~/apk/debug.keystore -storepass wdtpass1 -keypass wdtpass1 -alias wdt -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=GameCraft AI" 2>/dev/null
$BT/apksigner sign --ks ~/apk/debug.keystore --ks-pass pass:wdtpass1 --key-pass pass:wdtpass1 --out /downloads/WhoDrewThat-v0.8.apk out/aligned.apk
$BT/aapt2 dump badging /downloads/WhoDrewThat-v0.8.apk | head -8
ls -la /downloads/WhoDrewThat-v0.8.apk
