//! Bind local helpers to a non-inheritable Windows job before sending input.
//! Closing the job also stops descendants like FFmpeg and whisper-cli.
use crate::*;
use std::os::windows::io::{FromRawHandle, OwnedHandle};
use windows_sys::Win32::System::JobObjects::*;
pub fn contain(child: &tokio::process::Child) -> R<OwnedHandle> {
    limited(child, 0)
}
pub fn limited(child: &tokio::process::Child, bytes: usize) -> R<OwnedHandle> {
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return Err(err(std::io::Error::last_os_error()));
        }
        let handle = OwnedHandle::from_raw_handle(job);
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if bytes != 0 {
            info.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_PROCESS_MEMORY;
            info.ProcessMemoryLimit = bytes;
        }
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            std::mem::size_of_val(&info) as u32,
        ) == 0
            || AssignProcessToJobObject(
                job,
                child
                    .raw_handle()
                    .ok_or("The worker exited before startup.")?,
            ) == 0
        {
            return Err(format!(
                "Cannot supervise the local worker. {}",
                std::io::Error::last_os_error()
            ));
        }
        Ok(handle)
    }
}
#[cfg(test)]
mod tests {
    #[tokio::test]
    async fn containment() {
        let mut p = tokio::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "worker::tests::sleeper", "--ignored"])
            .creation_flags(0x08000000)
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let handle = super::contain(&p).unwrap();
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(500), p.wait())
                .await
                .is_err()
        );
        drop(handle);
        // Windows may report zero for job closure. Verify the sleeping process exited within the deadline.
        tokio::time::timeout(std::time::Duration::from_secs(4), p.wait())
            .await
            .unwrap()
            .unwrap();
    }
    #[test]
    #[ignore = "spawned by containment test"]
    fn sleeper() {
        std::thread::sleep(std::time::Duration::from_secs(15))
    }
}
