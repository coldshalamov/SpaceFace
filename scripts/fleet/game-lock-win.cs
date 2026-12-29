using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// Windows 10+ can start the command already in its job. Its descendants inherit membership
// even when detached, and the sole non-inherited job handle closes if this owner is killed.
public static class SpaceFaceGameJob
{
    private const uint QueryLimitedInformation = 0x1000;
    private const uint SynchronizeAndQuery = 0x100000 | QueryLimitedInformation;
    private const uint WaitTimeout = 258;
    private const uint KillOnJobClose = 0x2000;
    private const uint JobMemoryLimit = 0x0200;
    private const uint JobObjectQuery = 0x0004;
    private const int FileNotFound = 2;
    private const int BasicAccountingInformation = 1;
    private const int BasicProcessIdList = 3;
    private const int ExtendedLimitInformation = 9;
    private const int MoreData = 234;
    private const int MemorySampleLimit = 180;
    private const int MemorySampleMemberLimit = 64;
    private const int HostPressureExit = 75;
    private const ulong MiB = 1024UL * 1024UL;
    // Only count currently backed commit. The laptop's fixed page file cannot
    // supply speculative growth, and paging under pressure has caused bugchecks.
    private const ulong CommitReserveMiB = 6144;
    private const ulong PhysicalReserveMiB = 6144;
    private const ulong DiskReserveMiB = 12288;
    private static readonly IntPtr JobListAttribute = new IntPtr(0x2000d);
    private static readonly IntPtr HandleListAttribute = new IntPtr(0x20002);
    private const uint ExtendedStartupInfoPresent = 0x00080000;
    private const uint CreateNoWindow = 0x08000000;
    private const uint UseShowWindowAndStdHandles = 0x00000101;

    public static int Run(string commandLine, int ownerPid, long claimedAt, string stopPath, string nonce,
        string jobPath, long commitLimitMiB, long roomWaitMs)
    {
        IntPtr owner = OpenProcess(SynchronizeAndQuery, false, ownerPid);
        if (owner == IntPtr.Zero) throw LastError("open the lock owner");
        FileStream waiting = null;
        try
        {
            long created, exited, kernel, user;
            Check(GetProcessTimes(owner, out created, out exited, out kernel, out user), "identify the lock owner");
            if (DateTime.FromFileTimeUtc(created) > DateTimeOffset.FromUnixTimeMilliseconds(claimedAt).UtcDateTime)
                throw new InvalidOperationException("The lock owner's process ID has been reused");
            if (WaitForSingleObject(owner, 0) != WaitTimeout || File.Exists(stopPath))
                return 1;

            var volumes = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
                Path.GetPathRoot(Environment.SystemDirectory),
                Path.GetPathRoot(Directory.GetCurrentDirectory()),
                Path.GetPathRoot(Path.GetTempPath()),
            };
            var memory = ReadHostMemory();
            string pressure = HostPressure(memory, volumes);
            if (pressure != null) return ReportHostPressure(pressure);
            // A normal 32 GiB reference machine gets a job limit of up to 8 GiB.
            // Keep the host reserve even if the caller requested a larger job.
            ulong availableCommit = AvailableCommitMiB(memory);
            ulong requested = commitLimitMiB > 0 ? (ulong)commitLimitMiB :
                Math.Min(8192UL, Math.Max(1024UL, ToMiB(memory.PhysicalTotal, memory.PageSize) / 4));
            ulong safeCommit = Math.Min(availableCommit - CommitReserveMiB,
                ToMiB(memory.PhysicalAvailable, memory.PageSize) - PhysicalReserveMiB);
            safeCommit = LeaveRoomToGrow(jobPath, safeCommit);
            requested = Math.Min(requested, 8192UL);
            // A Swarm fight commits 4.5 to 5.5 GiB. Started on the scraps the tests left over it dies
            // halfway and wastes its turn, so wait a while for room; a run of tests waits for its
            // share the same way instead of failing. The limits below still decide.
            // Focused jobs are capped at 4096 MiB by game-lock.mjs. Setting
            // a larger ceiling on a browser run must not turn it into a test
            // that starts with only 1 GiB available.
            bool reserveGame = commitLimitMiB == 0 || requested > 4096UL;
            ulong wanted = Math.Min(reserveGame ? GameShareMiB : 1024UL, requested);
            // While a full game waits here, its share counts as taken: without that every new run of
            // tests takes what the last one gave back, and the game starts on scraps or is turned away
            // after an hour in the queue (23 Dec). The marker goes with this process, however it ends.
            waiting = reserveGame ? HoldRoom(jobPath, nonce) : null;
            var roomWait = System.Diagnostics.Stopwatch.StartNew();
            bool reportedWait = false;
            while (roomWait.ElapsedMilliseconds < roomWaitMs)
            {
                ulong room = Math.Min(safeCommit, RemainingBudget(jobPath,
                    Math.Max(1024UL, ToMiB(memory.PhysicalTotal, memory.PageSize) / 3), waiting != null));
                if (room >= wanted) break;
                if (!reportedWait)
                {
                    reportedWait = true;
                    Console.Error.WriteLine("[game-lock] Waiting for memory before starting. " + room
                        + " MiB available after reservations, " + wanted + " MiB needed. Rechecking for up to "
                        + (roomWaitMs / 1000) + " s. No need to restart.");
                }
                if (WaitForSingleObject(owner, 2000) != WaitTimeout || File.Exists(stopPath)) return 1;
                memory = ReadHostMemory();
                pressure = HostPressure(memory, volumes);
                if (pressure != null) return ReportHostPressure(pressure);
                safeCommit = LeaveRoomToGrow(jobPath, Math.Min(AvailableCommitMiB(memory) - CommitReserveMiB,
                    ToMiB(memory.PhysicalAvailable, memory.PageSize) - PhysicalReserveMiB));
            }
            if (safeCommit < wanted)
                return ReportHostPressure("only " + safeCommit + " MiB of job commit above the host reserve");
            if (reportedWait)
                Console.Error.WriteLine("[game-lock] Memory wait ended after " + (roomWait.ElapsedMilliseconds / 1000) + " s.");
            ulong jobCommitMiB = Math.Min(safeCommit, requested);

            IntPtr job = CreateJobObjectW(IntPtr.Zero, JobName(nonce));
            if (job == IntPtr.Zero) throw LastError("create the Windows job");
            try
            {
                // Separate agent terminals may already belong to different parent
                // jobs. Windows cannot nest one shared child under both. Reserve
                // the combined allowance at launch, then enforce each share in
                // its own kill-on-close job. Only admission takes the mutex.
                using (var gate = new Mutex(false, @"Local\SpaceFaceWorkAdmission"))
                {
                    try { gate.WaitOne(); }
                    catch (AbandonedMutexException) { /* We own the abandoned mutex. */ }
                    try
                    {
                        ulong hostMiB = ToMiB(memory.PhysicalTotal, memory.PageSize);
                        ulong remaining = RemainingBudget(jobPath, Math.Max(1024UL, hostMiB / 3), waiting != null);
                        if (remaining < wanted)
                            return ReportHostPressure("only " + remaining + " MiB left in the shared job budget");
                        jobCommitMiB = Math.Min(jobCommitMiB, remaining);
                        var limits = new LimitInformation();
                        limits.Basic.Flags = KillOnJobClose | JobMemoryLimit;
                        limits.JobMemory = new UIntPtr(checked(jobCommitMiB * MiB));
                        Check(SetInformationJobObject(job, ExtendedLimitInformation, ref limits, Marshal.SizeOf(limits)),
                            "set Windows job limits");
                        File.WriteAllText(jobPath, "");
                        // The job's own limit counts from here on.
                        if (waiting != null) waiting.Dispose();
                    }
                    finally { gate.ReleaseMutex(); }
                }
                try
                {
                    Console.Error.WriteLine("[game-lock] Windows job commit limit " + jobCommitMiB + " MiB");
                    IntPtr command = StartInJob(job, commandLine);
                    try { return WaitForCommand(owner, command, job, stopPath, volumes); }
                    finally { CloseHandle(command); }
                }
                finally
                {
                    DrainJob(job);
                    LimitInformation peak;
                    if (QueryJobLimits(job, ExtendedLimitInformation, out peak,
                        Marshal.SizeOf(typeof(LimitInformation)), IntPtr.Zero))
                    {
                        Console.Error.WriteLine("[game-lock] Windows job peak commit "
                            + (peak.PeakJobMemory.ToUInt64() / MiB) + " of " + jobCommitMiB + " MiB");
                    }
                    File.Delete(jobPath);
                }
            }
            finally
            {
                CloseHandle(job);
            }
        }
        finally
        {
            if (waiting != null) waiting.Dispose();
            CloseHandle(owner);
        }
    }

    public static bool IsIdle(string nonce)
    {
        IntPtr job = OpenJobObjectW(JobObjectQuery, false, JobName(nonce));
        if (job == IntPtr.Zero)
        {
            if (Marshal.GetLastWin32Error() == FileNotFound) return true;
            throw LastError("open the interrupted job");
        }
        try
        {
            return ActiveProcesses(job) == 0;
        }
        finally
        {
            CloseHandle(job);
        }
    }

    private static string JobName(string nonce)
    {
        return "Local\\SpaceFaceGameJob-" + nonce;
    }

    private const ulong GameShareMiB = 5632;
    private const string RoomPrefix = "game-room-";

    private static FileStream HoldRoom(string jobPath, string nonce)
    {
        return new FileStream(Path.Combine(Path.GetDirectoryName(jobPath), RoomPrefix + nonce),
            FileMode.Create, FileAccess.Write, FileShare.Read, 1, FileOptions.DeleteOnClose);
    }

    // Free memory still counts what a loading game was promised and has not used yet. Tests let in on that
    // number met the game as it grew, and the host reserve ended it in round two (23 Dec).
    private static ulong LeaveRoomToGrow(string jobPath, ulong safeMiB)
    {
        const string prefix = "game-job-";
        foreach (string marker in Directory.EnumerateFiles(Path.GetDirectoryName(jobPath), prefix + "*"))
        {
            string id = Path.GetFileName(marker).Substring(prefix.Length);
            Guid parsed;
            if (!Guid.TryParseExact(id, "D", out parsed)) continue;
            IntPtr other = OpenJobObjectW(JobObjectQuery, false, JobName(id));
            if (other == IntPtr.Zero) continue;
            try
            {
                LimitInformation limits;
                if (!QueryJobLimits(other, ExtendedLimitInformation, out limits,
                    Marshal.SizeOf(typeof(LimitInformation)), IntPtr.Zero)) continue;
                ulong promised = limits.JobMemory.ToUInt64() / MiB;
                ulong used = limits.PeakJobMemory.ToUInt64() / MiB;
                // A test run rarely uses its whole share; most end between 400 and 900 MiB. Six let in within
                // the same few seconds each saw the memory the other five were about to take.
                if (promised < 4096) promised = Math.Min(promised, 900UL);
                if (used >= promised) continue;
                ulong owed = promised - used;
                if (owed >= safeMiB) return 0;
                safeMiB -= owed;
            }
            finally { CloseHandle(other); }
        }
        return safeMiB;
    }

    private static ulong RemainingBudget(string jobPath, ulong remaining, bool isWaitingGame)
    {
        if (!isWaitingGame)
        {
            foreach (string room in Directory.EnumerateFiles(Path.GetDirectoryName(jobPath), RoomPrefix + "*"))
            {
                // Its holder keeps it open; one left by a power cut deletes cleanly and counts for nothing.
                try { File.Delete(room); continue; }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { continue; }
                if (GameShareMiB >= remaining) return 0;
                remaining -= GameShareMiB;
            }
        }
        const string prefix = "game-job-";
        foreach (string marker in Directory.EnumerateFiles(Path.GetDirectoryName(jobPath), prefix + "*"))
        {
            string id = Path.GetFileName(marker).Substring(prefix.Length);
            Guid parsed;
            if (!Guid.TryParseExact(id, "D", out parsed)) continue;
            IntPtr other = OpenJobObjectW(JobObjectQuery, false, JobName(id));
            if (other == IntPtr.Zero)
            {
                if (Marshal.GetLastWin32Error() == FileNotFound) continue; // stale marker
                throw LastError("open a concurrent job");
            }
            try
            {
                LimitInformation limits;
                Check(QueryJobLimits(other, ExtendedLimitInformation, out limits,
                    Marshal.SizeOf(typeof(LimitInformation)), IntPtr.Zero), "read a concurrent job limit");
                ulong reserved = limits.JobMemory.ToUInt64() / MiB;
                if (reserved >= remaining) return 0;
                remaining -= reserved;
            }
            finally { CloseHandle(other); }
        }
        return remaining;
    }

    private static IntPtr StartInJob(IntPtr job, string commandLine)
    {
        IntPtr size = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref size);
        if (size == IntPtr.Zero) throw LastError("size the process attributes");

        IntPtr attributes = Marshal.AllocHGlobal(size);
        IntPtr jobList = Marshal.AllocHGlobal(IntPtr.Size);
        var streams = new IntPtr[3];
        IntPtr handleList = Marshal.AllocHGlobal(streams.Length * IntPtr.Size);
        try
        {
            Check(InitializeProcThreadAttributeList(attributes, 2, 0, ref size), "initialize process attributes");
            try
            {
                Marshal.WriteIntPtr(jobList, job);
                Check(UpdateProcThreadAttribute(attributes, 0, JobListAttribute, jobList, new IntPtr(IntPtr.Size),
                    IntPtr.Zero, IntPtr.Zero), "attach the job at process creation");
                streams[0] = InheritableStream(-10, 0x80000000); // stdin, GENERIC_READ
                streams[1] = InheritableStream(-11, 0x40000000); // stdout, GENERIC_WRITE
                streams[2] = InheritableStream(-12, 0x40000000); // stderr, GENERIC_WRITE
                Marshal.Copy(streams, 0, handleList, streams.Length);
                Check(UpdateProcThreadAttribute(attributes, 0, HandleListAttribute, handleList,
                    new IntPtr(streams.Length * IntPtr.Size), IntPtr.Zero, IntPtr.Zero), "pass standard handles");

                var info = new StartupInfoEx();
                info.Size = Marshal.SizeOf(info);
                info.Flags = UseShowWindowAndStdHandles;
                info.StandardInput = streams[0];
                info.StandardOutput = streams[1];
                info.StandardError = streams[2];
                info.Attributes = attributes;
                ProcessInformation process;
                Check(CreateProcessW(null, new StringBuilder(commandLine), IntPtr.Zero, IntPtr.Zero, true,
                    ExtendedStartupInfoPresent | CreateNoWindow, IntPtr.Zero, null, ref info, out process),
                    "start the locked command");
                CloseHandle(process.Thread);
                return process.Process;
            }
            finally
            {
                DeleteProcThreadAttributeList(attributes);
            }
        }
        finally
        {
            foreach (IntPtr stream in streams)
                if (stream != IntPtr.Zero) CloseHandle(stream);
            Marshal.FreeHGlobal(handleList);
            Marshal.FreeHGlobal(jobList);
            Marshal.FreeHGlobal(attributes);
        }
    }

    private static IntPtr InheritableStream(int standard, uint access)
    {
        IntPtr current = GetCurrentProcess();
        IntPtr original = GetStdHandle(standard);
        IntPtr copy;
        if (original != IntPtr.Zero && original != new IntPtr(-1))
        {
            Check(DuplicateHandle(current, original, current, out copy, 0, true, 2), "inherit a standard stream");
            return copy;
        }

        IntPtr nullStream = CreateFileW("NUL", access, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
        if (nullStream == new IntPtr(-1)) throw LastError("open a missing standard stream");
        try
        {
            Check(DuplicateHandle(current, nullStream, current, out copy, 0, true, 2), "inherit the null stream");
            return copy;
        }
        finally
        {
            CloseHandle(nullStream);
        }
    }

    private static int WaitForCommand(IntPtr owner, IntPtr command, IntPtr job, string stopPath,
        IEnumerable<string> volumes)
    {
        var handles = new[] { owner, command };
        var monitor = Stopwatch.StartNew();
        long nextPressureSample = 1000;
        int memorySamplesRemaining = Environment.GetEnvironmentVariable("SF_LOCK_MEMORY_SAMPLES") == "1"
            ? MemorySampleLimit : 0;
        while (!File.Exists(stopPath))
        {
            uint result = WaitForMultipleObjects(2, handles, false, 100);
            if (result == 0) return 1;
            if (result == 1)
            {
                uint code;
                Check(GetExitCodeProcess(command, out code), "read the command result");
                return unchecked((int)code);
            }
            if (result != WaitTimeout) throw LastError("wait for the command");
            if (monitor.ElapsedMilliseconds >= nextPressureSample)
            {
                string pressure = HostPressure(ReadHostMemory(), volumes);
                if (pressure != null) return ReportHostPressure(pressure);
                nextPressureSample = monitor.ElapsedMilliseconds + 1000;
                if (memorySamplesRemaining > 0)
                {
                    memorySamplesRemaining--;
                    WriteMemorySample(job, monitor.ElapsedMilliseconds);
                }
            }
        }
        return 1;
    }

    private static void WriteMemorySample(IntPtr job, long elapsedMs)
    {
        // The kernel peak is cumulative. Member rows are best-effort current private commit snapshots.
        LimitInformation limits;
        if (!QueryJobLimits(job, ExtendedLimitInformation, out limits,
            Marshal.SizeOf(typeof(LimitInformation)), IntPtr.Zero)) return;

        // Two DWORD counts followed by a pointer-sized array of process IDs.
        const int listOffset = 8;
        int listSize = listOffset + MemorySampleMemberLimit * IntPtr.Size;
        IntPtr processIds = Marshal.AllocHGlobal(listSize);
        try
        {
            Marshal.WriteInt64(processIds, 0);
            if (!QueryJobProcessIds(job, BasicProcessIdList, processIds, listSize, IntPtr.Zero)
                && Marshal.GetLastWin32Error() != MoreData) return;

            int assigned = Marshal.ReadInt32(processIds);
            int listed = Math.Min(MemorySampleMemberLimit, Marshal.ReadInt32(processIds, 4));
            var line = new StringBuilder("[game-lock] memory-sample {\"elapsedMs\":");
            line.Append(elapsedMs).Append(",\"utc\":\"")
                .Append(DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture))
                .Append("\",\"jobPeakCommitBytes\":").Append(limits.PeakJobMemory.ToUInt64())
                .Append(",\"assigned\":").Append(assigned)
                .Append(",\"listed\":").Append(listed).Append(",\"members\":[");
            bool first = true;
            var image = new StringBuilder(1024);
            for (int index = 0; index < listed; index++)
            {
                int pid = unchecked((int)Marshal.ReadIntPtr(processIds, listOffset + index * IntPtr.Size).ToInt64());
                IntPtr process = OpenProcess(QueryLimitedInformation, false, pid);
                if (process == IntPtr.Zero) continue;
                try
                {
                    // The process list is a snapshot. Check the opened handle to guard against PID reuse.
                    bool member;
                    ProcessMemoryCounters memory;
                    if (!IsProcessInJob(process, job, out member) || !member
                        || !GetProcessMemoryInfo(process, out memory, Marshal.SizeOf(typeof(ProcessMemoryCounters))))
                        continue;

                    if (!first) line.Append(',');
                    first = false;
                    line.Append("{\"pid\":").Append(unchecked((uint)pid)).Append(",\"exe\":");
                    int imageLength = image.Capacity;
                    if (QueryFullProcessImageNameW(process, 0, image, ref imageLength))
                    {
                        string path = image.ToString();
                        string name = path.Substring(path.LastIndexOf('\\') + 1);
                        line.Append('"');
                        foreach (char character in name)
                        {
                            if (character == '"' || character == '\\') line.Append('\\');
                            line.Append(Char.IsControl(character) ? '_' : character);
                        }
                        line.Append('"');
                    }
                    else line.Append("null");
                    line.Append(",\"privateCommitBytes\":").Append(memory.PrivateUsage.ToUInt64()).Append('}');
                }
                finally
                {
                    CloseHandle(process);
                }
            }
            line.Append("]}");
            try { Console.Error.WriteLine(line.ToString()); }
            catch (IOException) { }
        }
        finally
        {
            Marshal.FreeHGlobal(processIds);
        }
    }

    private static PerformanceInformation ReadHostMemory()
    {
        PerformanceInformation memory;
        Check(GetPerformanceInfo(out memory, (uint)Marshal.SizeOf(typeof(PerformanceInformation))),
            "read Windows memory headroom");
        return memory;
    }

    private static ulong ToMiB(UIntPtr pages, UIntPtr pageSize)
    {
        return pages.ToUInt64() * pageSize.ToUInt64() / MiB;
    }

    private static ulong AvailableCommitMiB(PerformanceInformation memory)
    {
        ulong total = memory.CommitTotal.ToUInt64();
        ulong limit = memory.CommitLimit.ToUInt64();
        return limit > total ? ToMiB(new UIntPtr(limit - total), memory.PageSize) : 0;
    }

    private static string HostPressure(PerformanceInformation memory, IEnumerable<string> volumes)
    {
        ulong commit = AvailableCommitMiB(memory);
        if (commit < CommitReserveMiB) return "Windows commit headroom fell to " + commit + " MiB";
        ulong physical = ToMiB(memory.PhysicalAvailable, memory.PageSize);
        if (physical < PhysicalReserveMiB) return "available Windows RAM fell to " + physical + " MiB";
        foreach (string volume in volumes)
        {
            if (String.IsNullOrEmpty(volume)) continue;
            ulong available, total, free;
            if (!GetDiskFreeSpaceExW(volume, out available, out total, out free))
                return "Windows could not check free space on " + volume + " (" + Marshal.GetLastWin32Error() + ")";
            ulong reserve = Math.Min(DiskReserveMiB, Math.Max(1024UL, total / MiB / 20));
            if (available / MiB < reserve)
                return "available disk space on " + volume + " fell to " + available / MiB + " MiB";
        }
        return null;
    }

    private static int ReportHostPressure(string pressure)
    {
        Console.Error.WriteLine("[game-lock] Host pressure ended the locked command because " + pressure);
        return HostPressureExit;
    }

    private static void DrainJob(IntPtr job)
    {
        if (ActiveProcesses(job) == 0) return;
        Check(TerminateJobObject(job, 1), "terminate the job");
        while (ActiveProcesses(job) > 0) Thread.Sleep(20);
    }

    private static uint ActiveProcesses(IntPtr job)
    {
        AccountingInformation accounting;
        Check(QueryInformationJobObject(job, BasicAccountingInformation, out accounting,
            Marshal.SizeOf(typeof(AccountingInformation)), IntPtr.Zero), "count the job's remaining processes");
        return accounting.ActiveProcesses;
    }

    private static Win32Exception LastError(string operation)
    {
        var error = new Win32Exception(Marshal.GetLastWin32Error());
        return new Win32Exception(error.NativeErrorCode, "Could not " + operation + ": " + error.Message);
    }

    private static void Check(bool ok, string operation)
    {
        if (!ok) throw LastError(operation);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimitInformation
    {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinimumWorkingSet, MaximumWorkingSet;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PerformanceInformation
    {
        public uint Size;
        public UIntPtr CommitTotal, CommitLimit, CommitPeak, PhysicalTotal, PhysicalAvailable, SystemCache;
        public UIntPtr KernelTotal, KernelPaged, KernelNonpaged, PageSize;
        public uint HandleCount, ProcessCount, ThreadCount;
    }

    [DllImport("psapi.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetPerformanceInfo(out PerformanceInformation performance, uint size);

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessMemoryCounters
    {
        public uint Size, PageFaultCount;
        public UIntPtr PeakWorkingSet, WorkingSet, PeakPagedPool, PagedPool, PeakNonPagedPool, NonPagedPool;
        public UIntPtr PagefileUsage, PeakPagefileUsage, PrivateUsage;
    }

    [DllImport("psapi.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetProcessMemoryInfo(IntPtr process, out ProcessMemoryCounters counters, int size);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, ExactSpelling = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref int size);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsProcessInJob(IntPtr process, IntPtr job, [MarshalAs(UnmanagedType.Bool)] out bool member);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, ExactSpelling = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetDiskFreeSpaceExW(string directory, out ulong available, out ulong total, out ulong free);

    [StructLayout(LayoutKind.Sequential)]
    private struct IoCounters
    {
        public ulong ReadOperations, WriteOperations, OtherOperations;
        public ulong ReadBytes, WriteBytes, OtherBytes;
    }

    [DllImport("kernel32.dll", EntryPoint = "QueryInformationJobObject", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryJobLimits(IntPtr job, int kind, out LimitInformation info,
        int infoSize, IntPtr returnLength);

    [DllImport("kernel32.dll", EntryPoint = "QueryInformationJobObject", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryJobProcessIds(IntPtr job, int kind, IntPtr info, int infoSize, IntPtr returnLength);

    [StructLayout(LayoutKind.Sequential)]
    private struct LimitInformation
    {
        public BasicLimitInformation Basic;
        public IoCounters Io;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct AccountingInformation
    {
        public long UserTime, KernelTime, PeriodUserTime, PeriodKernelTime;
        public uint PageFaults, TotalProcesses, ActiveProcesses, TerminatedProcesses;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfoEx
    {
        public int Size;
        public IntPtr Reserved, Desktop, Title;
        public uint X, Y, Width, Height, Columns, Rows, Fill, Flags;
        public ushort ShowWindow, ReservedSize;
        public IntPtr ReservedBytes, StandardInput, StandardOutput, StandardError, Attributes;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInformation
    {
        public IntPtr Process, Thread;
        public uint ProcessId, ThreadId;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetProcessTimes(IntPtr process, out long created, out long exited,
        out long kernel, out long user);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern IntPtr CreateJobObjectW(IntPtr attributes, string name);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern IntPtr OpenJobObjectW(uint access, bool inherit, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int kind, ref LimitInformation info, int size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool QueryInformationJobObject(IntPtr job, int kind, out AccountingInformation info,
        int size, IntPtr returnSize);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool TerminateJobObject(IntPtr job, uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, uint flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value,
        IntPtr size, IntPtr previous, IntPtr returnSize);
    [DllImport("kernel32.dll")]
    private static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetStdHandle(int handle);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool DuplicateHandle(IntPtr sourceProcess, IntPtr source, IntPtr targetProcess,
        out IntPtr target, uint access, bool inherit, uint options);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern IntPtr CreateFileW(string path, uint access, uint share, IntPtr attributes,
        uint disposition, uint options, IntPtr template);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool CreateProcessW(string application, StringBuilder commandLine, IntPtr processAttributes,
        IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string directory, ref StartupInfoEx info,
        out ProcessInformation process);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForMultipleObjects(uint count, IntPtr[] handles, bool all, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
}
