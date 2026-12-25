// Cobalt has no Element.remove(), which the clock, SponsorBlock and others use.
if (!Element.prototype.remove) {
    Element.prototype.remove = function () {
        if (this.parentNode) this.parentNode.removeChild(this);
    };
}
