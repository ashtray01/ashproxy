# Beta milestones

- [x] Fork upstream, pin the baseline and build the Windows engine.
- [x] Create the Wails window and expose per-user login registration.
- [x] Supervise a separate core process, verify listener ownership and collect traffic over inherited pipes.
- [x] Add tray, startup preferences, themes, configuration, subnet ACLs, authentication and bandwidth limits.
- [x] Show real traffic, active inbound TCP clients, a bounded session log and 30 days of SQLite history.
- [x] Package a portable directory with the engine, GUI, licenses and Russian quick start.
- [x] Add parent proxy selection and restore versioned configuration backups.
- [x] Allow several client subnets with any mask (`0.0.0.0/0` included), keep lifetime, daily and monthly traffic with a reset, and show the application icon.
- [x] Give the executable its icon, version and publisher block, and publish 1.0.0 as an authentic ashproxy repository.
- [x] Verify start, proxying and restart from the packaged ZIP on a clean Windows virtual machine.
- [x] Add tray controls and status colours, window placement, address copying, graph tooltips, daily and session totals, and client filters.
- [x] Recover after unexpected core exit with bounded retries and optional Windows notifications.
- [ ] Add Windows service mode, detailed per-connection control and latency probes.
- [ ] Add lossless config editing, multi-user management, English localization and update checks.
- [ ] Complete the Windows test matrix (logout/login hook, Windows 10) and sign the binaries.
