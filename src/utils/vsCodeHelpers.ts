import * as vscode from "vscode";




export async function confirm(prompt: string): Promise<boolean> {
	const answer = await vscode.window.showWarningMessage(
		prompt,
		{ modal: true },
		...["Yes", "No"]
	);
	const value = (answer === "Yes")

	console.log(`< confirm: ${value}`);
	return value;
}


/**
 * Open File Dialog to choose a file
 * @param fileType the name of files (e.g. 'CSV files')
 * @param extension the extension (e.g. 'csv')
 */
export async function chooseFile(fileType: string, extension: string): Promise<vscode.Uri | undefined> {
	const files = await vscode.window.showOpenDialog({
		canSelectMany: false,
		openLabel: 'Open',
		filters: {
			[fileType]: [extension],
			// eslint-disable-next-line @typescript-eslint/naming-convention
			'All files': ['*']
		}
	});
	return files?.[0];
}


/**
 * Opens a file in preview, with the given language when it is available
 */
export async function openPreview(uri: vscode.Uri | string, language = "log", preview = true) {
	if (typeof uri === 'string') {
		uri = vscode.Uri.file(uri)
	}
	let document = await vscode.workspace.openTextDocument(uri);
	const supportedLanguages = await vscode.languages.getLanguages();
	const languageId = supportedLanguages.includes(language) ? language : 'plaintext';
	document = await vscode.languages.setTextDocumentLanguage(document, languageId);
	await vscode.window.showTextDocument(document, { preview, preserveFocus: true });
}
