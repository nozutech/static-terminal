# Static

Static is a terminal for macOS. Each tab runs a login shell in a pseudoterminal, and xterm.js draws it. The sidebar lists the tabs and shows the logo of the command line program in the foreground.

Static keeps several command line sessions distinct in that sidebar. Each tab can have a title, a pin, a color, and labels. After a restart, Static restores those values. Static does not save scrollback.

## Install a release

1. Download the `.dmg` from the [latest release](https://github.com/nozutech/static-terminal/releases/latest). This build is for Apple Silicon.
2. Open the disk image and drag static-terminal to Applications.
3. Open the app from Applications.

## Development

You need Node.js, Rust, and the Xcode Command Line Tools.

```bash
npm install
npm run tauri dev
```

## macOS and unsigned builds

Release builds are not signed or notarized with an Apple Developer certificate yet. The first time you open a downloaded copy, macOS may say it cannot check the app for malware, or that the app is damaged. Gatekeeper blocks unsigned downloads. The app is not damaged.

To open it:

1. Right-click static-terminal in Applications, choose Open, then choose Open again.
2. If that option is missing, open System Settings, then Privacy and Security. Find the message about static-terminal and click Open Anyway.

macOS asks this only the first time.

## License

Static is licensed under the GNU General Public License v3.0. See [LICENSE](LICENSE).
