# Manual Windows build

Use PowerShell in the extracted source root after installing the prerequisites in the README. These commands assume a fresh dedicated vcpkg checkout. Skip clone and bootstrap when reusing a checkout made for this project. Stop on any command failure.

```powershell
$V = Join-Path $env:USERPROFILE 'tally-vcpkg-2026-06-24'
git clone --depth 1 --branch 2026.06.24 https://github.com/microsoft/vcpkg.git $V
& "$V\bootstrap-vcpkg.bat" -disableMetrics
& "$V\vcpkg.exe" install 'ffmpeg[core,avcodec,avformat]:x64-windows' 'nlohmann-json:x64-windows' --disable-metrics
cmake -S . -B build\win64 -G 'Visual Studio 17 2022' -A x64 "-DCMAKE_TOOLCHAIN_FILE=$V\scripts\buildsystems\vcpkg.cmake" -DVCPKG_TARGET_TRIPLET=x64-windows -DVCPKG_MANIFEST_MODE=OFF
cmake --build build\win64 --config Release --parallel
ctest --test-dir build\win64 -C Release --output-on-failure
dotnet publish desktop\Tally.Desktop.csproj -c Release -r win-x64 --self-contained false -o out\Phase2
Copy-Item build\win64\Release\Tally.Engine.exe out\Phase2 -Force
Get-ChildItem build\win64\Release -Filter *.dll | Copy-Item -Destination out\Phase2 -Force
foreach ($Name in 'avcodec','avformat','avutil') {
    Copy-Item "$V\installed\x64-windows\bin\$Name*.dll" out\Phase2 -Force
}
foreach ($Name in 'ffmpeg','nlohmann-json') {
    Copy-Item "$V\installed\x64-windows\share\$Name\copyright" "out\Phase2\$Name-notices.txt" -Force
}
.\out\Phase2\Tally.Desktop.exe
```

The build uses dynamic FFmpeg libraries. Do not mix import libraries and DLLs from different versions. If a DLL is missing, inspect the Release directory and the vcpkg triplet. The .NET 10 Desktop Runtime x64 is needed to launch a framework-dependent build on another Windows machine.

## Portable core checks

On a Linux compiler host with CMake 3.24+, a C++20 compiler, Ninja and the nlohmann JSON development headers, run the following in the source root.

```sh
cmake -S . -B build/core -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build/core
ctest --test-dir build/core --output-on-failure
```

If the JSON headers are outside the default search path, add `-DJSON_INCLUDE=/path/to/include` to the first command. The directory must contain `nlohmann/json.hpp`. Only the test targets are built on non-Windows platforms.
