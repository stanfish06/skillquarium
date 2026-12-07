# iOS Versioning and Compatibility

## Observed Versions

- Local SDK package: `v6.7.5.33005` (the package this skill was written against; now a major version behind).
- Current release: `7.2.6`, the newest entry in the [Meeting SDK for iOS changelog](https://developers.zoom.us/changelog/meeting-sdk/ios/) as of 2026-12-07. Version 7.0.0 shipped on 2026-04-01.
- Docs baseline: current iOS Meeting SDK docs tree captured on this crawl.

## 7.x Requirements and Breaking Changes

- 7.0.0 and later need Xcode 26 or later and the iOS 26 base SDK; remove `-ld_classic` from Other Linker Flags if your project sets it. Apps run on physical 64-bit iPhone/iPad devices with iOS 15.0 or later ([get started](https://developers.zoom.us/docs/meeting-sdk/ios/get-started/), [7.0.0](https://developers.zoom.us/changelog/meeting-sdk/ios/7.0.0/)).
- 7.0.0: `setBOOption:` now returns `MobileRTCSDKError` instead of `BOOL`, and returns `MobileRTCSDKError_Breakout_Room_Not_Created` if no breakout room exists yet. `onJoinMeetingInfo:completion:` is deprecated in favor of `onJoinMeetingInfoRequired:` with `MobileRTCJoinMeetingInfoHandler`.
- 7.2.1: removes all APIs deprecated before 7.0.0. Each raw-audio send call must carry no more than 100 ms of audio, or it returns `MobileRTCRawData_Send_Too_Much_Data_In_Single_Time` ([7.2.1](https://developers.zoom.us/changelog/meeting-sdk/ios/7.2.1/)).
- 7.2.6: government domains require FIPS mode. Set `enableFips` to `YES` on `MobileRTCSDKInitContext` before initializing; otherwise `switchDomain:force:` returns `NO` for a government domain ([7.2.6](https://developers.zoom.us/changelog/meeting-sdk/ios/7.2.6/)).

## Compatibility Practices

- Pin an exact SDK package release; when upgrading from 6.x, read every changelog entry from 7.0.0 onward first.
- Re-verify category/protocol method availability on upgrades.
- Re-test background/audio interruption flows every upgrade.

## Contradiction/Drift Notes

- Package `README.md` points to generic Meeting SDK docs root, while platform docs live at `/meeting-sdk/ios/`.
- Package changelog file only links externally; keep your own integration delta notes per release.
