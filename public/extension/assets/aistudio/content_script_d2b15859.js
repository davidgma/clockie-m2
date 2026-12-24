
function createMenu() {
	elements = document.querySelectorAll('*');

	for (let i = 0; i < elements.length; i++) {

		if (getComputedStyle(elements[i]).position === 'fixed') {
			elements[i].parentNode.removeChild(elements[i]);
		}
		if (getComputedStyle(elements[i]).position === 'sticky') {
			elements[i].parentNode.removeChild(elements[i]);
		}
	}
}

createMenu();
