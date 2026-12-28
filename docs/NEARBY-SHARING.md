# Send skills to a nearby device

Open **Share skills** in the sidebar on both desktops. Nearby sharing works between Skill-Desk installations on Windows, macOS and Linux on the same local network. It requires no account, hosted service or separate LocalSend app.

## Receive on the destination desktop

1. Choose **Receive skills**. You can also choose **Add skill → Receive from a device**.
2. Keep the window open. It shows a temporary device name, a security code, a six-digit PIN and any local network addresses.
3. Compare the security code on both screens. Give the PIN only to the sender you intended.
4. Check the incoming device name and package size, then choose **Accept package** or **Reject**.
5. Choose the destination library and **Review received package**. Inspect the files and choose **Install selected skills** to install.

Accepting the transfer holds the ZIP in memory. Installation requires a separate review and uses the existing [package validation and conflict checks](SKILL-PACKAGES.md). Closing the sharing window before review discards the received package.

## Send to one or more desktops

1. In **Library**, select a skill and choose **Share skills → Send skills**. The current copy is preselected. You can also start from **Skill actions (•••) → Export package**.
2. Choose the copies to send from the current workspace and agent. Search by skill or agent name. **Select all shown** adds filtered results. **Clear selection** removes every selection, including hidden items.
3. Choose **Review package** and check the included files for private content. Use **Change selection** to adjust the package.
4. Choose **Send to device**, then select the receiving desktop. Compare the displayed security codes, confirm that they match and enter that desktop's six-digit PIN.
5. Choose **Request transfer**. The receiver must accept before any package content is sent.
6. For a third desktop, start **Receive skills** there. After the first transfer succeeds, choose **Send to another device** on the sender. This starts a fresh connection using the same reviewed package. Compare the new receiver's security code and enter its PIN. Each receiver approves and installs separately.

Each transfer is a snapshot. Later edits stay on the device where you made them. In a preview build, installations and edits affect the preview library only.

## Connect with an address or QR code

If discovery misses the receiver, open **Connect using an address or QR code** on the sender.

- Enter the IPv4 address and port displayed on the receiver, or use **Show address QR code → Copy address** on the receiver.
- For an image, choose **Show address QR code** on the receiver. If there are multiple addresses, choose the one on your shared network. Capture just the code and paste it into the sender's address field or select its image file. PNG, JPEG, WebP and GIF files up to 5 MB are supported.

The QR code contains only the local address and port. Skill-Desk reads the image locally. Verify the filled address, choose **Find device**, compare security codes and enter the PIN. Reading the image does not initiate a connection or authorize a transfer.

## Use a file instead

Choose **Share skills → Export package → Review package → Save package to Downloads**. Transfer that ZIP by USB or your preferred file service, then choose **Share skills → Import package** on the other desktop. Review and install there. Preview builds save the ZIP to the Downloads folder in their dedicated profile. The confirmation shows the exact path.

## Network troubleshooting

Allow Skill-Desk local-network access if macOS requests it. If Windows Firewall asks about the bundled service, allow access on your trusted private network. Guest Wi-Fi, client isolation, VPN routing and managed network policies can prevent devices from reaching one another. Skill-Desk does not change firewall rules or router settings.

The first version supports local IPv4 networks. It does not transfer across the public internet or discover IPv6-only peers. USB or file-based package transfer remains available if the network blocks sharing.

## Stop, reject and retry

**Stop sharing**, Close, or Escape closes the sharing listener and cancels local transfer work. A pending request on the other device may remain visible until it is rejected or expires. Pending approval expires after 90 seconds. An approved upload has a 120-second transfer deadline. Interrupted transfers must restart from the beginning.

Sharing sessions expire after 10 minutes. They also expire after 60 seconds without the sharing window checking in, including a closed browser tab or disconnected UI. A completed received package must be opened for review before the session expires. App updates wait for sharing to close.

## What is exposed while sharing

A dedicated temporary HTTPS listener handles transfer requests. It has no management, filesystem-browsing, skill-listing or installation endpoints. The existing application management API remains bound to loopback.

Discovery advertises a random session name, a certificate fingerprint, a port and transfer capability. It does not announce your hostname, skill names, files or CLI login. Local addresses are necessarily visible to devices on the same network.

Transfers use TLS with a fresh session certificate. The sender checks the complete certificate fingerprint before sending metadata or package bytes. Compare the displayed security code to verify the intended receiver. Device names alone cannot verify identity. The receiver PIN and explicit acceptance provide additional checks. Ten incorrect PIN attempts block further offers for that session. Reopen Receive to create a new session.

The receiver checks the transfer's SHA-256 digest before making it available for package review. A checksum detects changes to the transferred bytes. Review imported instructions and scripts before using them.

## Implementation scope

This implements the discovery and upload portion of the [LocalSend v2 protocol](https://github.com/localsend/protocol), with Skill-Desk-specific discovery metadata and a one-package limit. It is tested between Skill-Desk instances. General file sharing, browser downloads, remembered device trust and full interoperability with the standalone LocalSend app are not supported in this release.

UDP discovery uses multicast address `224.0.0.167` on port `53317`. HTTPS prefers TCP `53317` and selects an available port if it is occupied; the selected address is shown in Receive. Multicast responses are rate-limited. Metadata, simultaneous connections and package sizes are bounded. Only **Send to device** or **Receive skills** starts a sharing listener or discovery loop.
