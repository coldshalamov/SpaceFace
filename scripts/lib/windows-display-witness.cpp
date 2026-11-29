#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <wrl/client.h>

#include <array>
#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cwchar>
#include <filesystem>
#include <fstream>
#include <limits>
#include <optional>
#include <string>

using Microsoft::WRL::ComPtr;

namespace {
constexpr unsigned kCell = 3;
constexpr unsigned kWidth = 48 * kCell;
constexpr unsigned kHeight = kCell;
constexpr unsigned kReadbackSlots = 8;

int64_t qpc() {
    LARGE_INTEGER value{};
    QueryPerformanceCounter(&value);
    return value.QuadPart;
}

void calibrate(std::ostream& out, int64_t frequency, const char* boundary) {
    int64_t bestWindow = std::numeric_limits<int64_t>::max();
    int64_t bestBefore = 0;
    int64_t bestAfter = 0;
    ULARGE_INTEGER bestUtc{};
    for (int index = 0; index < 24; ++index) {
        FILETIME utc{};
        const auto before = qpc();
        GetSystemTimePreciseAsFileTime(&utc);
        const auto after = qpc();
        if (after - before < bestWindow) {
            bestWindow = after - before;
            bestBefore = before;
            bestAfter = after;
            bestUtc.LowPart = utc.dwLowDateTime;
            bestUtc.HighPart = utc.dwHighDateTime;
        }
    }
    out << "{\"kind\":\"calibration\",\"boundary\":\"" << boundary
        << "\",\"qpc\":" << bestBefore + bestWindow / 2
        << ",\"qpcBefore\":" << bestBefore << ",\"qpcAfter\":" << bestAfter
        << ",\"qpcFrequency\":" << frequency << ",\"utcFileTime100ns\":\"" << bestUtc.QuadPart
        << "\"}\n";
}

bool matches(const uint8_t* pixel, bool rgb, bool red, bool green, bool blue) {
    constexpr unsigned low = 24;
    constexpr unsigned high = 231;
    const auto channel = [=](unsigned value, bool on) { return on ? value >= high : value <= low; };
    return channel(pixel[rgb ? 0 : 2], red) && channel(pixel[1], green)
        && channel(pixel[rgb ? 2 : 0], blue);
}

uint8_t checksum(uint32_t id) {
    return static_cast<uint8_t>(id ^ (id >> 8) ^ (id >> 16) ^ (id >> 24));
}

std::optional<uint32_t> decodeMarker(const void* data, unsigned pitch, bool rgb) {
    if (!data || pitch < kWidth * 4) return {};
    const auto* row = static_cast<const uint8_t*>(data) + pitch * (kCell / 2);
    uint32_t id = 0;
    uint8_t check = 0;
    for (unsigned cell = 0; cell < 48; ++cell) {
        const auto* pixel = row + (cell * kCell + kCell / 2) * 4;
        if (cell < 8) {
            if (!matches(pixel, rgb, cell % 2 == 0, cell % 2 == 1, true)) return {};
        } else {
            const bool on = matches(pixel, rgb, true, true, true);
            if (!on && !matches(pixel, rgb, false, false, false)) return {};
            if (on && cell < 40) id |= uint32_t{1} << (cell - 8);
            if (on && cell >= 40) check |= static_cast<uint8_t>(1u << (cell - 40));
        }
    }
    return check == checksum(id) ? std::optional<uint32_t>{id} : std::nullopt;
}

bool testDecoder() {
    constexpr unsigned pitch = kWidth * 4 + 64;
    std::array<uint8_t, pitch * kHeight> bytes{};
    const auto stamp = [&](uint32_t id, bool rgb) {
        for (unsigned y = 0; y < kHeight; ++y) {
            for (unsigned x = 0; x < kWidth; ++x) {
                const unsigned cell = x / kCell;
                const bool on = cell >= 40 ? ((checksum(id) >> (cell - 40)) & 1)
                    : (cell >= 8 && ((id >> (cell - 8)) & 1));
                const bool red = cell < 8 ? cell % 2 == 0 : on;
                const bool green = cell < 8 ? cell % 2 == 1 : on;
                const bool blue = cell < 8 || on;
                auto* pixel = bytes.data() + y * pitch + x * 4;
                pixel[rgb ? 0 : 2] = red ? 255 : 0;
                pixel[1] = green ? 255 : 0;
                pixel[rgb ? 2 : 0] = blue ? 255 : 0;
                pixel[3] = 255;
            }
        }
    };
    for (const bool rgb : {false, true}) {
        for (const uint32_t id : {0u, 1u, 0x9a2603ffu, 0xffffffffu}) {
            stamp(id, rgb);
            if (decodeMarker(bytes.data(), pitch, rgb) != id) return false;
        }
        auto* pixel = bytes.data() + pitch + (40 * kCell + 1) * 4;
        pixel[0] ^= 255; pixel[1] ^= 255; pixel[2] ^= 255;
        if (decodeMarker(bytes.data(), pitch, rgb)) return false;
        stamp(42, rgb);
        bytes[pitch + 4] = 125;
        if (decodeMarker(bytes.data(), pitch, rgb)) return false;
    }
    return true;
}

struct Monitor {
    ComPtr<IDXGIAdapter1> adapter;
    ComPtr<IDXGIOutput1> output;
    DXGI_OUTPUT_DESC desc{};
};

HRESULT findMonitor(LONG x, LONG y, Monitor& result) {
    ComPtr<IDXGIFactory1> factory;
    auto status = CreateDXGIFactory1(IID_PPV_ARGS(&factory));
    if (FAILED(status)) return status;
    for (UINT adapterIndex = 0; ; ++adapterIndex) {
        ComPtr<IDXGIAdapter1> adapter;
        status = factory->EnumAdapters1(adapterIndex, &adapter);
        if (status == DXGI_ERROR_NOT_FOUND) break;
        if (FAILED(status)) return status;
        for (UINT outputIndex = 0; ; ++outputIndex) {
            ComPtr<IDXGIOutput> output;
            status = adapter->EnumOutputs(outputIndex, &output);
            if (status == DXGI_ERROR_NOT_FOUND) break;
            if (FAILED(status)) return status;
            DXGI_OUTPUT_DESC desc{};
            status = output->GetDesc(&desc);
            if (FAILED(status)) return status;
            const RECT& rect = desc.DesktopCoordinates;
            if (!desc.AttachedToDesktop || x < rect.left || y < rect.top
                || int64_t{x} + kWidth > rect.right || int64_t{y} + kHeight > rect.bottom) continue;
            status = output.As(&result.output);
            if (FAILED(status)) return status;
            result.adapter = adapter;
            result.desc = desc;
            return S_OK;
        }
    }
    return DXGI_ERROR_NOT_FOUND;
}

void emitError(std::ostream& out, const char* operation, HRESULT status) {
    out << "{\"kind\":\"error\",\"operation\":\"" << operation << "\",\"hresult\":"
        << static_cast<uint32_t>(status) << ",\"qpc\":" << qpc() << "}\n";
    std::fprintf(stderr, "%s failed (HRESULT 0x%08lx)\n", operation, static_cast<unsigned long>(status));
}

struct Slot {
    ComPtr<ID3D11Texture2D> texture;
    int64_t present = 0;
    int64_t acquired = 0;
    UINT accumulated = 0;
    DWORD foregroundPid = 0;
    bool clientForeground = false;
};

struct Counts {
    uint64_t timeouts = 0;
    uint64_t pointerOnly = 0;
    uint64_t frames = 0;
    uint64_t valid = 0;
    uint64_t invalid = 0;
    uint64_t repeated = 0;
    uint64_t accumulatedMissed = 0;
    uint64_t readbackDropped = 0;
    uint64_t notForeground = 0;
    bool failed = false;
};

bool stopRequested(HANDLE input) {
    if (!input) return false;
    DWORD available = 0;
    if (!PeekNamedPipe(input, nullptr, 0, nullptr, &available, nullptr) || available == 0) return false;
    char byte = 0;
    DWORD read = 0;
    return ReadFile(input, &byte, 1, &read, nullptr) && read == 1;
}

int capture(LONG x, LONG y, DWORD expectedPid, bool clientRelative, HWND clientWindow,
            double seconds, std::ostream& out) {
    LARGE_INTEGER frequency{};
    if (!QueryPerformanceFrequency(&frequency) || frequency.QuadPart <= 0) {
        emitError(out, "QueryPerformanceFrequency", E_FAIL);
        return 1;
    }
    DWORD startForegroundPid = 0;
    const HWND startForeground = GetForegroundWindow();
    if (startForeground) GetWindowThreadProcessId(startForeground, &startForegroundPid);
    POINT clientOrigin{};
    if (clientRelative || clientWindow) {
        if (!clientWindow && (!startForeground || startForegroundPid != expectedPid)) {
            emitError(out, "Foreground window does not match --client-origin PID", E_ACCESSDENIED);
            return 1;
        }
        if (!clientWindow) clientWindow = startForeground;
        DWORD clientPid = 0;
        if (!IsWindow(clientWindow) || !GetWindowThreadProcessId(clientWindow, &clientPid) || clientPid == 0) {
            emitError(out, "Invalid --client-hwnd window", E_INVALIDARG);
            return 1;
        }
        if (expectedPid != 0 && clientPid != expectedPid) {
            emitError(out, "Client HWND does not match --pid", E_ACCESSDENIED);
            return 1;
        }
        expectedPid = clientPid;
        RECT client{};
        if (!GetClientRect(clientWindow, &client) || !ClientToScreen(clientWindow, &clientOrigin)) {
            emitError(out, "Resolve requested client rectangle", HRESULT_FROM_WIN32(GetLastError()));
            return 1;
        }
        if (x < client.left || y < client.top
            || int64_t{x} + kWidth > client.right || int64_t{y} + kHeight > client.bottom) {
            emitError(out, "ROI outside requested client rectangle", E_INVALIDARG);
            return 1;
        }
        x += clientOrigin.x;
        y += clientOrigin.y;
    }
    Monitor monitor;
    auto status = findMonitor(x, y, monitor);
    if (FAILED(status)) { emitError(out, "Select output containing ROI", status); return 1; }
    if (monitor.desc.Rotation != DXGI_MODE_ROTATION_IDENTITY) {
        emitError(out, "Rotated output unsupported", E_NOTIMPL);
        return 1;
    }
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    status = D3D11CreateDevice(monitor.adapter.Get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                              nullptr, 0, D3D11_SDK_VERSION, &device, nullptr, &context);
    if (FAILED(status)) { emitError(out, "D3D11CreateDevice", status); return 1; }
    ComPtr<IDXGIOutputDuplication> duplication;
    status = monitor.output->DuplicateOutput(device.Get(), &duplication);
    if (FAILED(status)) { emitError(out, "DuplicateOutput", status); return 1; }
    DXGI_OUTDUPL_DESC desc{};
    duplication->GetDesc(&desc);
    if (desc.Rotation != DXGI_MODE_ROTATION_IDENTITY) {
        emitError(out, "Rotated duplication unsupported", E_NOTIMPL);
        return 1;
    }
    const DXGI_FORMAT format = desc.ModeDesc.Format;
    const bool rgb = format == DXGI_FORMAT_R8G8B8A8_UNORM;
    if (!rgb && format != DXGI_FORMAT_B8G8R8A8_UNORM) {
        emitError(out, "Unsupported duplication pixel format", E_NOTIMPL);
        return 1;
    }
    const RECT& rect = monitor.desc.DesktopCoordinates;
    D3D11_BOX box{};
    box.left = static_cast<unsigned>(x - rect.left);
    box.top = static_cast<unsigned>(y - rect.top);
    box.right = box.left + kWidth;
    box.bottom = box.top + kHeight;
    box.back = 1;
    if (box.right > desc.ModeDesc.Width || box.bottom > desc.ModeDesc.Height) {
        emitError(out, "Duplication output geometry differs from desktop ROI", E_INVALIDARG);
        return 1;
    }
    D3D11_TEXTURE2D_DESC staging{};
    staging.Width = kWidth;
    staging.Height = kHeight;
    staging.MipLevels = 1;
    staging.ArraySize = 1;
    staging.Format = format;
    staging.SampleDesc.Count = 1;
    staging.Usage = D3D11_USAGE_STAGING;
    staging.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    std::array<Slot, kReadbackSlots> slots{};
    for (auto& slot : slots) {
        status = device->CreateTexture2D(&staging, nullptr, &slot.texture);
        if (FAILED(status)) { emitError(out, "Create ROI readback texture", status); return 1; }
    }
    out << "{\"kind\":\"output\",\"x\":" << x << ",\"y\":" << y << ",\"width\":" << kWidth
        << ",\"height\":" << kHeight << ",\"monitorLeft\":" << rect.left << ",\"monitorTop\":" << rect.top
        << ",\"monitorRight\":" << rect.right << ",\"monitorBottom\":" << rect.bottom
        << ",\"refreshNumerator\":" << desc.ModeDesc.RefreshRate.Numerator
        << ",\"refreshDenominator\":" << desc.ModeDesc.RefreshRate.Denominator
        << ",\"expectedForegroundPid\":" << expectedPid << ",\"startForegroundPid\":" << startForegroundPid;
    if (clientWindow) {
        out << ",\"clientOriginX\":" << clientOrigin.x << ",\"clientOriginY\":" << clientOrigin.y
            << ",\"clientHwnd\":\"0x" << std::hex << reinterpret_cast<uintptr_t>(clientWindow) << std::dec
            << "\",\"clientForegroundAtStart\":" << (startForeground == clientWindow ? "true" : "false");
    }
    out << "}\n";
    calibrate(out, frequency.QuadPart, "start");
    out.flush();

    Counts counts;
    unsigned head = 0;
    unsigned length = 0;
    std::optional<uint32_t> lastId;
    const auto record = [&](const Slot& slot, std::optional<uint32_t> id, bool dropped) {
        const bool foreground = slot.clientForeground
            && (expectedPid == 0 ? slot.foregroundPid != 0 : slot.foregroundPid == expectedPid);
        const bool repeated = foreground && id && lastId == id;
        ++counts.frames;
        if (!foreground) ++counts.notForeground;
        if (dropped) ++counts.readbackDropped;
        else if (!id) ++counts.invalid;
        else if (foreground) ++counts.valid;
        if (repeated) ++counts.repeated;
        if (id && foreground) lastId = id;
        out << "{\"kind\":\"frame\",\"qpc\":" << slot.present
            << ",\"acquiredQpc\":" << slot.acquired << ",\"accumulatedFrames\":" << slot.accumulated
            << ",\"foregroundPid\":" << slot.foregroundPid << ",\"foreground\":" << (foreground ? "true" : "false")
            << ",\"valid\":" << (foreground && id ? "true" : "false")
            << ",\"decoded\":" << (id ? "true" : "false") << ",\"repeated\":" << (repeated ? "true" : "false")
            << ",\"readbackDropped\":" << (dropped ? "true" : "false") << ",\"frameId\":";
        if (id) out << *id;
        else out << "null";
        out << "}\n";
    };
    const auto drain = [&]() {
        while (length != 0) {
            auto& slot = slots[head];
            D3D11_MAPPED_SUBRESOURCE mapped{};
            const auto mappedStatus = context->Map(slot.texture.Get(), 0, D3D11_MAP_READ,
                                                    D3D11_MAP_FLAG_DO_NOT_WAIT, &mapped);
            if (mappedStatus == DXGI_ERROR_WAS_STILL_DRAWING) return;
            if (FAILED(mappedStatus)) {
                emitError(out, "Map ROI readback", mappedStatus);
                counts.failed = true;
                return;
            }
            const auto id = decodeMarker(mapped.pData, mapped.RowPitch, rgb);
            context->Unmap(slot.texture.Get(), 0);
            record(slot, id, false);
            head = (head + 1) % kReadbackSlots;
            --length;
        }
    };
    const auto end = qpc() + static_cast<int64_t>(seconds * frequency.QuadPart);
    const HANDLE stdinHandle = GetStdHandle(STD_INPUT_HANDLE);
    const HANDLE stopPipe = GetFileType(stdinHandle) == FILE_TYPE_PIPE ? stdinHandle : nullptr;
    bool stopped = false;
    while (!counts.failed && qpc() < end) {
        if (stopRequested(stopPipe)) { stopped = true; break; }
        drain();
        if (counts.failed) break;
        DXGI_OUTDUPL_FRAME_INFO info{};
        ComPtr<IDXGIResource> resource;
        status = duplication->AcquireNextFrame(8, &info, &resource);
        const auto acquired = qpc();
        if (status == DXGI_ERROR_WAIT_TIMEOUT) { ++counts.timeouts; continue; }
        if (FAILED(status)) { emitError(out, "AcquireNextFrame", status); counts.failed = true; break; }
        if (info.LastPresentTime.QuadPart == 0) {
            ++counts.pointerOnly;
        } else {
            if (info.AccumulatedFrames > 1) counts.accumulatedMissed += info.AccumulatedFrames - 1;
            DWORD pid = 0;
            const HWND foreground = GetForegroundWindow();
            if (foreground) GetWindowThreadProcessId(foreground, &pid);
            const bool clientForeground = !clientWindow || foreground == clientWindow;
            if (length == kReadbackSlots) {
                Slot dropped;
                dropped.present = info.LastPresentTime.QuadPart; dropped.acquired = acquired;
                dropped.accumulated = info.AccumulatedFrames; dropped.foregroundPid = pid;
                dropped.clientForeground = clientForeground;
                record(dropped, {}, true);
            } else {
                ComPtr<ID3D11Texture2D> image;
                status = resource.As(&image);
                if (SUCCEEDED(status)) {
                    auto& slot = slots[(head + length) % kReadbackSlots];
                    slot.present = info.LastPresentTime.QuadPart; slot.acquired = acquired;
                    slot.accumulated = info.AccumulatedFrames; slot.foregroundPid = pid;
                    slot.clientForeground = clientForeground;
                    context->CopySubresourceRegion(slot.texture.Get(), 0, 0, 0, 0, image.Get(), 0, &box);
                    // Submit the copy before releasing DXGI's image. GPU completion is
                    // polled later with DO_NOT_WAIT on the independent staging ring.
                    context->Flush();
                    ++length;
                } else {
                    emitError(out, "Read duplication texture", status);
                    counts.failed = true;
                }
            }
        }
        status = duplication->ReleaseFrame();
        if (FAILED(status)) { emitError(out, "ReleaseFrame", status); counts.failed = true; }
    }
    const auto drainEnd = qpc() + frequency.QuadPart / 10;
    while (!counts.failed && length && qpc() < drainEnd) {
        drain();
        if (length) Sleep(1);
    }
    while (length) {
        record(slots[head], {}, true);
        head = (head + 1) % kReadbackSlots;
        --length;
    }
    calibrate(out, frequency.QuadPart, "end");
    out << "{\"kind\":\"summary\",\"failed\":" << (counts.failed ? "true" : "false")
        << ",\"stopped\":" << (stopped ? "true" : "false")
        << ",\"frames\":" << counts.frames << ",\"valid\":" << counts.valid << ",\"invalid\":" << counts.invalid
        << ",\"repeated\":" << counts.repeated << ",\"notForeground\":" << counts.notForeground
        << ",\"timeouts\":" << counts.timeouts << ",\"pointerOnly\":" << counts.pointerOnly
        << ",\"accumulatedMissed\":" << counts.accumulatedMissed << ",\"readbackDropped\":" << counts.readbackDropped
        << "}\n";
    out.flush();
    return counts.failed || !out ? 1 : 0;
}

std::optional<int64_t> readInteger(const wchar_t* raw) {
    wchar_t* end = nullptr;
    errno = 0;
    const auto value = std::wcstoll(raw, &end, 10);
    if (errno || end == raw || *end) return {};
    return value;
}
}

int wmain(int argc, wchar_t** argv) {
    if (argc == 2 && std::wstring(argv[1]) == L"--self-test") {
        const bool ok = testDecoder();
        std::puts(ok ? "display witness marker decoder PASS" : "display witness marker decoder FAIL");
        return ok ? 0 : 1;
    }
    std::optional<LONG> x, y;
    double seconds = 0;
    DWORD pid = 0;
    DWORD clientPid = 0;
    HWND clientWindow = nullptr;
    std::filesystem::path output;
    for (int index = 1; index + 1 < argc; index += 2) {
        const std::wstring key = argv[index];
        const auto* raw = argv[index + 1];
        const auto value = readInteger(raw);
        if (key == L"--out") output = raw;
        else if (key == L"--seconds") {
            wchar_t* end = nullptr;
            seconds = std::wcstod(raw, &end);
            if (end == raw || *end) seconds = 0;
        } else if (key == L"--pid" && value && *value > 0 && *value <= MAXDWORD) {
            pid = static_cast<DWORD>(*value);
        } else if (key == L"--client-origin" && value && *value > 0 && *value <= MAXDWORD) {
            clientPid = static_cast<DWORD>(*value);
        } else if (key == L"--client-hwnd") {
            wchar_t* end = nullptr;
            errno = 0;
            const auto handle = std::wcstoull(raw, &end, 16);
            if (errno || end == raw || *end || raw[0] == L'-'
                || handle == 0 || handle > std::numeric_limits<uintptr_t>::max()) {
                std::fputs("Invalid --client-hwnd. Supply the native handle in hexadecimal.\n", stderr);
                return 2;
            }
            clientWindow = reinterpret_cast<HWND>(static_cast<uintptr_t>(handle));
        } else if ((key == L"--x" || key == L"--y") && value &&
                   *value >= std::numeric_limits<LONG>::min() && *value <= std::numeric_limits<LONG>::max()) {
            (key == L"--x" ? x : y) = static_cast<LONG>(*value);
        } else {
            std::fwprintf(stderr, L"Invalid display witness argument %ls\n", argv[index]);
            return 2;
        }
    }
    if (argc % 2 != 1 || !x || !y || !(seconds > 0 && seconds <= 600) || output.empty()
        || (clientPid && (clientWindow || (pid && clientPid != pid)))) {
        std::fputs("Usage: windows-display-witness --x PX --y PX --seconds N --out FILE [--pid PID] [--client-origin PID | --client-hwnd HEX]\n", stderr);
        return 2;
    }
    if (!SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) {
        // Being already configured by a manifest is safe only if it is per-monitor aware.
        if (GetAwarenessFromDpiAwarenessContext(GetThreadDpiAwarenessContext()) != DPI_AWARENESS_PER_MONITOR_AWARE) {
            std::fputs("Cannot acquire per-monitor physical desktop coordinates\n", stderr);
            return 1;
        }
    }
    std::ofstream out(output, std::ios::binary | std::ios::trunc);
    if (!out) { std::fputs("Cannot open display witness output\n", stderr); return 1; }
    return capture(*x, *y, clientPid ? clientPid : pid, clientPid != 0, clientWindow, seconds, out);
}
